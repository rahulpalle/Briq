-- Auth project. Existing memberships and client calls remain valid.
alter table briq_private.organization_members add column admin boolean not null default false;
create table briq_private.organization_items(
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references briq_private.organizations on delete cascade,
  kind text not null check(kind in ('team','project','event','message','file','audit')),
  title text not null check(length(trim(title)) between 1 and 4000),
  author uuid references auth.users on delete set null,
  happened timestamptz not null default now(),
  starts timestamptz,
  status text check(status in ('Planned','In progress','Done')),
  payload bytea check(octet_length(payload)<=2097152),
  unique(org_id,id)
);
create index organization_items_feed on briq_private.organization_items(org_id,kind,happened desc);
create table briq_private.organization_assignments(
  org_id uuid not null, item_id uuid not null, member_id uuid not null,
  primary key(org_id,item_id,member_id),
  foreign key(org_id,item_id) references briq_private.organization_items(org_id,id) on delete cascade,
  foreign key(org_id,member_id) references briq_private.organization_members(organization_id,user_id) on delete cascade
);
alter table briq_private.organization_items enable row level security;
alter table briq_private.organization_assignments enable row level security;
revoke all on briq_private.organization_items,briq_private.organization_assignments from public,anon,authenticated;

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
    case
      when operation='rename' then
        update briq_private.organizations set name=trim(input) where id=org;
        audit_label:='Renamed organization to '||trim(input);
      when operation='invite' then
        select id into target from auth.users where lower(email)=lower(trim(input)) and email_confirmed_at is not null and deleted_at is null;
        if target is null then raise exception 'Verified account required'; end if;
        insert into briq_private.organization_members(organization_id,user_id) values(org,target) on conflict do nothing;
        if not found then raise exception 'Already invited or joined'; end if;
        audit_label:='Invited '||trim(input);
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
          update briq_private.organization_members set admin=false where organization_id=org and user_id=target;
          audit_label:='Transferred ownership to '||label;
        else
          update briq_private.organization_members set admin=(operation='promote') where organization_id=org and user_id=target;
          audit_label:=case when operation='promote' then 'Granted admin to ' else 'Removed admin from ' end||label;
        end if;
      when operation in ('team','event','file','project','message') then
        args:=input::jsonb;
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
    'members',case when mine.accepted then (
      select jsonb_agg(jsonb_build_object('id',m.user_id,'email',u.email,'owner',m.user_id=o.owner_id,'admin',m.admin,'accepted',m.accepted)
        order by m.user_id=o.owner_id desc,u.email)
      from briq_private.organization_members m join auth.users u on u.id=m.user_id
      where m.organization_id=o.id and (m.accepted or mine.admin or o.owner_id=actor)
    ) end,
    'items',case when mine.accepted and o.id=org then coalesce((
      select jsonb_agg(jsonb_build_object('id',i.id,'kind',i.kind,'title',i.title,'author',i.author,
        'time',i.happened,'starts',i.starts,'status',i.status,'size',octet_length(i.payload),
        'people',array(select member_id from briq_private.organization_assignments where item_id=i.id and org_id=o.id))
        order by i.happened desc)
      from briq_private.organization_items i where i.org_id=o.id and (i.kind<>'audit' or mine.admin or o.owner_id=actor)
    ),'[]'::jsonb) end) order by o.name,o.id)
    from briq_private.organization_members mine join briq_private.organizations o on o.id=mine.organization_id
    join auth.users creator on creator.id=o.owner_id where mine.user_id=actor),'[]'::jsonb);
end $$;
notify pgrst,'reload schema';
