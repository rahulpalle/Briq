-- Organization roles are scoped to one tenant. NULL means Member on a person,
-- and no additional privileges on a team. Teams grant the maximum per app.
create table briq_private.organization_roles(
  org_id uuid not null references briq_private.organizations on delete cascade,
  id uuid not null default gen_random_uuid(),
  name text not null check(length(trim(name)) between 1 and 60 and lower(trim(name)) not in ('owner','admin','member')),
  permissions jsonb not null check(jsonb_typeof(permissions)='object'),
  primary key(org_id,id)
);
create unique index role_names on briq_private.organization_roles(org_id,lower(name));
alter table briq_private.organization_roles enable row level security;
revoke all on briq_private.organization_roles from public,anon,authenticated;
alter table briq_private.organization_members add column role_id uuid,
  add foreign key(organization_id,role_id) references briq_private.organization_roles(org_id,id);
alter table briq_private.organization_items add column role_id uuid,
  add foreign key(org_id,role_id) references briq_private.organization_roles(org_id,id),
  add constraint only_teams_grant_access check(role_id is null or kind='team');
create index org_team_lookup on briq_private.organization_assignments(org_id,member_id);

create function briq_private.app_keys() returns text[] language sql immutable set search_path='' as $$
  select array['crm','folders','files','events','meetings','messages','Doc','Sheet','Slide','Note','Drawing','Chart','Form','Database','PDF','Snippet','Email','Agents','Simulations','Plugins','Scout','Activity'];
$$;
create function briq_private.member_access(tenant uuid,person uuid) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_object_agg(app,level) from (
    select app,case when m.admin or o.owner_id=person or m.role_id is null then 2
      else greatest(coalesce((base.permissions->>app)::int,0),coalesce(max((extra.permissions->>app)::int),0)) end as level
    from briq_private.organization_members m
    join briq_private.organizations o on o.id=m.organization_id
    cross join unnest(briq_private.app_keys()) app
    left join briq_private.organization_roles base on base.org_id=tenant and base.id=m.role_id
    left join briq_private.organization_assignments a on a.org_id=tenant and a.member_id=person
    left join briq_private.organization_items t on t.org_id=tenant and t.id=a.item_id and t.kind='team'
    left join briq_private.organization_roles extra on extra.org_id=tenant and extra.id=t.role_id
    where m.organization_id=tenant and m.user_id=person and m.accepted
    group by app,m.admin,o.owner_id,m.role_id,base.permissions
  ) levels;
$$;
revoke all on function briq_private.app_keys(),briq_private.member_access(uuid,uuid) from public,anon,authenticated;
create or replace function public.briq_organizations(operation text default 'list',org uuid default null,input text default '')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  principal uuid;
  manager boolean;
  joined boolean;
  target uuid;
  args jsonb;
  item briq_private.organization_items%rowtype;
  label text;
  audit_label text;
  chosen uuid;
  role_name text;
  access_map jsonb;
  needed text;
begin
  if actor is null then raise exception 'Sign in required'; end if;
  if operation='create' then
    insert into briq_private.organizations(name,owner_id) values(trim(input),actor) returning id into org;
    insert into briq_private.organization_members(organization_id,user_id,accepted) values(org,actor,true);
    audit_label:='Created organization';
  elsif operation in ('accept','decline') then
    perform 1 from briq_private.organizations where id=org for update;
    if operation='accept' then
      update briq_private.organization_members set accepted=true where organization_id=org and user_id=actor and not accepted;
    else
      delete from briq_private.organization_members where organization_id=org and user_id=actor and not accepted;
    end if;
    if not found then raise exception 'Invitation unavailable'; end if;
    audit_label:=case operation when 'accept' then 'Joined organization' else 'Declined invitation' end;
  elsif operation<>'list' or operation is null then
    select owner_id into principal from briq_private.organizations where id=org for update;
    select accepted,admin or actor=principal into joined,manager from briq_private.organization_members
      where organization_id=org and user_id=actor;
    if joined is not true then raise exception 'Membership required'; end if;
    if operation in ('invite','remove','team','assign','unassign','rename') and not manager then raise exception 'Owner or admin required'; end if;
    if operation in ('promote','demote','transfer') and principal<>actor then raise exception 'Owner required'; end if;
    access_map:=briq_private.member_access(org,actor);
    case
      when operation in ('save-role','delete-role','member-role','team-role') then
        if actor<>principal then raise exception 'Owner required'; end if;
        args:=input::jsonb;
        chosen:=nullif(args->>'role','')::uuid;
        if chosen is not null then
          select name into role_name from briq_private.organization_roles where org_id=org and id=chosen;
          if not found then raise exception 'Role unavailable'; end if;
        end if;
        if operation='save-role' then
          label:=trim(args->>'name');
          if jsonb_typeof(args->'permissions') is distinct from 'object' then raise exception 'Invalid permissions'; end if;
          if exists(select 1 from jsonb_each(args->'permissions') p where not (p.key=any(briq_private.app_keys()))
            or p.value::text not in ('0','1','2') or (p.value::text='1' and p.key not in ('files','folders','crm','events','meetings','messages')))
            then raise exception 'Invalid permissions'; end if;
          if chosen is null then
            insert into briq_private.organization_roles(org_id,name,permissions) values(org,label,args->'permissions');
            audit_label:='Created role · '||label;
          else
            update briq_private.organization_roles set name=label,permissions=args->'permissions' where org_id=org and id=chosen;
            audit_label:='Updated role · '||role_name||' → '||label;
          end if;
        elsif operation='delete-role' then
          if chosen is null then raise exception 'Role unavailable'; end if;
          if exists(select 1 from briq_private.organization_members where organization_id=org and role_id=chosen)
            or exists(select 1 from briq_private.organization_items where org_id=org and role_id=chosen) then raise exception 'Role still assigned'; end if;
          delete from briq_private.organization_roles where org_id=org and id=chosen;
          audit_label:='Deleted role · '||role_name;
        elsif operation='member-role' then
          target:=(args->>'member')::uuid;
          update briq_private.organization_members set role_id=chosen,admin=false
            where organization_id=org and user_id=target and user_id<>principal;
          if not found then raise exception 'Member unavailable'; end if;
          select email into label from auth.users where id=target;
          audit_label:='Assigned '||coalesce(role_name,'Member')||' to '||label;
        else
          update briq_private.organization_items set role_id=chosen where org_id=org and id=(args->>'id')::uuid and kind='team' returning title into label;
          if not found then raise exception 'Team unavailable'; end if;
          audit_label:='Team access · '||label||' · '||coalesce(role_name,'No additional access');
        end if;
      when operation='rename-team' then
        if not manager then raise exception 'Owner or admin required'; end if;
        args:=input::jsonb;
        label:=trim(args->>'name');
        if length(label)>80 then raise exception 'Team name too long'; end if;
        update briq_private.organization_items set title=label where org_id=org and id=(args->>'id')::uuid and kind='team';
        if not found then raise exception 'Team unavailable'; end if;
        audit_label:='Renamed team · '||label;
      when operation='rename' then
        update briq_private.organizations set name=trim(input) where id=org;
        audit_label:='Renamed organization to '||trim(input);
      when operation in ('invite','invite-role') then
        if operation='invite-role' then
          if actor<>principal then raise exception 'Owner required'; end if;
          args:=input::jsonb;
          chosen:=(args->>'role')::uuid;
          select name into role_name from briq_private.organization_roles where org_id=org and id=chosen;
          if not found then raise exception 'Role unavailable'; end if;
          input:=args->>'email';
        end if;
        select id into target from auth.users where lower(email)=lower(trim(input)) and email_confirmed_at is not null and deleted_at is null;
        if target is null then raise exception 'Verified account required'; end if;
        insert into briq_private.organization_members(organization_id,user_id,role_id) values(org,target,chosen) on conflict do nothing;
        if not found then raise exception 'Already invited or joined'; end if;
        audit_label:='Invited '||trim(input)||coalesce(' · '||role_name,'');
      when operation in ('remove','leave','promote','demote','transfer') then
        target:=case when operation='leave' then actor else input::uuid end;
        if target=principal then raise exception 'Transfer ownership first'; end if;
        select u.email into label from briq_private.organization_members m join auth.users u on m.user_id=u.id
          where m.organization_id=org and m.user_id=target and (m.accepted or operation='remove')
          and (actor=principal or not m.admin or actor=target);
        if not found then raise exception 'Member unavailable'; end if;
        if operation in ('remove','leave') then
          delete from briq_private.organization_members where organization_id=org and user_id=target;
          audit_label:=case when operation='leave' then 'Left organization' else 'Removed '||label end;
        elsif operation='transfer' then
          update briq_private.organizations set owner_id=target where id=org;
          update briq_private.organization_members set admin=false,role_id=null where organization_id=org and user_id=target;
          audit_label:='Transferred ownership to '||label;
        else
          update briq_private.organization_members set admin=(operation='promote'),role_id=null where organization_id=org and user_id=target;
          audit_label:=case when operation='promote' then 'Granted admin to ' else 'Removed admin from ' end||label;
        end if;
      when operation in ('team','event','file','project','message') then
        args:=input::jsonb;
        needed:=case operation when 'event' then 'events' when 'message' then 'messages' when 'file' then 'files' when 'project' then 'folders' end;
        if needed is not null and (access_map->>needed)::int is distinct from 2 then raise exception 'Edit access required'; end if;
        label:=trim(args->>'title');
        if operation<>'message' and length(label)>200 then raise exception 'Title too long'; end if;
        if operation='event' and args->>'starts' is null then raise exception 'Date required'; end if;
        if operation='file' and (args->>'data' is null or length(args->>'data')>2796204) then raise exception 'File too large'; end if;
        insert into briq_private.organization_items(org_id,kind,title,author,starts,status,payload)
          values(org,operation,label,actor,case when operation='event' then (args->>'starts')::timestamptz end,
          case when operation='project' then 'Planned' end,case when operation='file' then decode(args->>'data','base64') end);
        if operation<>'message' then audit_label:='Created '||operation||' · '||label; end if;
      when operation in ('assign','unassign','status','delete','download') then
        args:=input::jsonb;
        select * into item from briq_private.organization_items where org_id=org and id=(args->>'id')::uuid and kind<>'audit';
        if not found then raise exception 'Item unavailable'; end if;
        needed:=case item.kind when 'event' then 'events' when 'message' then 'messages' when 'file' then 'files' when 'project' then 'folders' end;
        if item.kind='team' and not manager then raise exception 'Owner or admin required'; end if;
        if needed is not null and coalesce((access_map->>needed)::int,0)<(case when operation='download' then 1 else 2 end)
          then raise exception 'Access denied'; end if;
        if operation='download' and item.kind='file' then
          return to_jsonb(encode(item.payload,'base64'));
        elsif operation='delete' then
          if not manager and item.author is distinct from actor then raise exception 'Admin required'; end if;
          delete from briq_private.organization_items where id=item.id;
          audit_label:='Deleted '||item.kind||case when item.kind='message' then '' else ' · '||item.title end;
        elsif operation='status' and item.kind='project' and args->>'status' is not null then
          update briq_private.organization_items set status=args->>'status' where id=item.id;
          audit_label:=item.title||' · '||(args->>'status');
        elsif operation in ('assign','unassign') and item.kind in ('team','project') then
          target:=(args->>'member')::uuid;
          select u.email into label from briq_private.organization_members m join auth.users u on m.user_id=u.id
            where m.organization_id=org and m.user_id=target and m.accepted;
          if not found then raise exception 'Member unavailable'; end if;
          if operation='assign' then
            insert into briq_private.organization_assignments values(org,item.id,target) on conflict do nothing;
          else
            delete from briq_private.organization_assignments where org_id=org and item_id=item.id and member_id=target;
          end if;
          audit_label:=case when operation='assign' then 'Added ' else 'Removed ' end||label||' · '||item.title;
        else raise exception 'Invalid item action'; end if;
      else raise exception 'Unknown operation';
    end case;
  end if;
  if audit_label is not null then
    insert into briq_private.organization_items(org_id,kind,title,author) values(org,'audit',audit_label,actor);
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',o.id,'name',o.name,'owner',o.owner_id=actor,'admin',mine.admin,'accepted',mine.accepted,'inviter',creator.email,
    'permissions',rights.perms,
    'roleName',case when mine.accepted then (select name from briq_private.organization_roles where org_id=o.id and id=mine.role_id) end,
    'roles',case when mine.accepted and (o.owner_id=actor or mine.admin) then coalesce((
      select jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'permissions',r.permissions) order by r.name)
      from briq_private.organization_roles r where r.org_id=o.id),'[]'::jsonb) end,
    'members',case when mine.accepted then (
      select jsonb_agg(jsonb_build_object('id',m.user_id,'email',u.email,'owner',m.user_id=o.owner_id,'admin',m.admin,'accepted',m.accepted,
        'roleId',m.role_id,'roleName',(select name from briq_private.organization_roles where org_id=o.id and id=m.role_id),
        'permissions',case when o.id=org and (o.owner_id=actor or mine.admin or m.user_id=actor) then briq_private.member_access(o.id,m.user_id) end)
        order by m.user_id=o.owner_id desc,u.email)
      from briq_private.organization_members m join auth.users u on u.id=m.user_id
      where m.organization_id=o.id and (m.accepted or mine.admin or o.owner_id=actor)
    ) end,
    'items',case when mine.accepted and o.id=org then coalesce((
      select jsonb_agg(jsonb_build_object('id',i.id,'kind',i.kind,'roleId',i.role_id,'title',i.title,'author',i.author,
        'time',i.happened,'starts',i.starts,'status',i.status,'size',octet_length(i.payload),
        'people',array(select member_id from briq_private.organization_assignments where item_id=i.id and org_id=o.id))
        order by i.happened desc)
      from briq_private.organization_items i where i.org_id=o.id and case i.kind
        when 'audit' then mine.admin or o.owner_id=actor
        when 'team' then true
        when 'file' then (rights.perms->>'files')::int>0
        when 'message' then (rights.perms->>'messages')::int>0
        when 'event' then (rights.perms->>'events')::int>0
        when 'project' then (rights.perms->>'folders')::int>0 else false end
    ),'[]'::jsonb) end) order by o.name,o.id)
    from briq_private.organization_members mine join briq_private.organizations o on o.id=mine.organization_id
    join auth.users creator on creator.id=o.owner_id
    cross join lateral (select briq_private.member_access(o.id,actor) perms offset 0) rights where mine.user_id=actor),'[]'::jsonb);
end $$;
create or replace function public.briq_workspace_records(org uuid, changes jsonb default '[]')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  change jsonb;
  bucket text;
  key text;
  prior jsonb;
  replacement jsonb;
  access_map jsonb;
begin
  perform 1 from briq_private.organizations where id=org for share;
  if not exists(select 1 from briq_private.organization_members where organization_id=org and user_id=auth.uid() and accepted for share)
    then raise exception 'Membership required' using errcode='42501'; end if;
  access_map:=briq_private.member_access(org,auth.uid());
  if jsonb_array_length(changes)>0 then
    -- Serialize patches per organization, including concurrent inserts.
    perform pg_advisory_xact_lock(hashtextextended(org::text,0));
    for change in select value from jsonb_array_elements(changes) loop
      bucket:=change->>'collection';
      key:=change->>'id';
      replacement:=nullif(change->'after','null'::jsonb);
      select body into prior from briq_private.workspace_records where org_id=org and collection=bucket and record_id=key;
      -- Check both old and new kinds before comparing contents or changing type.
      if (prior is not null and (access_map->>(case when bucket='events' and prior->>'type'='meeting' then 'meetings' else bucket end))::int is distinct from 2)
        or (replacement is not null and (access_map->>(case when bucket='events' and replacement->>'type'='meeting' then 'meetings' else bucket end))::int is distinct from 2)
        then raise exception 'Edit access required'; end if;
      if prior is distinct from nullif(change->'before','null'::jsonb) then
        raise exception 'Workspace record changed' using errcode='40001';
      end if;
      if replacement is null then
        delete from briq_private.workspace_records where org_id=org and collection=bucket and record_id=key;
      else
        if (jsonb_typeof(replacement)='object' and replacement->>'id'=key
          and jsonb_typeof(replacement->'id')='string' and octet_length(replacement::text)<=2097152 and
          case bucket
            when 'folders' then replacement->>'type'='Folder' and jsonb_typeof(replacement->'name')='string'
              and jsonb_typeof(coalesce(replacement->'tasks','[]'))='array'
            when 'events' then replacement->>'type' in ('event','meeting') and jsonb_typeof(replacement->'when')='string'
              and not replacement ?| array['meetingArchiveAccess','meetingStats','personalMeeting','provider'] AND coalesce(replacement->>'private','false')='false'
            when 'crm' then replacement->>'kind' in ('person','company','deal','call','list') and jsonb_typeof(replacement->'name')='string'
            else false end) is not true then raise exception 'Invalid workspace record'; end if;
        insert into briq_private.workspace_records values(org,bucket,key,replacement)
          on conflict(org_id,collection,record_id) do update set body=excluded.body;
      end if;
    end loop;
  end if;
  return coalesce((select jsonb_object_agg(collection,records) from (
    select collection,jsonb_agg(body order by record_id) records from briq_private.workspace_records
    where org_id=org and (access_map->>(case when collection='events' and body->>'type'='meeting' then 'meetings' else collection end))::int>0
    group by collection
  ) grouped),'{}') || jsonb_build_object('permissions',access_map);
end $$;
revoke all on function public.briq_workspace_records(uuid,jsonb) from public,anon;
grant execute on function public.briq_workspace_records(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
