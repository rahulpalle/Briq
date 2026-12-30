-- Auth project. Shared application data only. Never store account preferences,
-- mail drafts, Scout chats, connected accounts or meeting credentials here.
create table briq_private.workspace_records (
  org_id uuid references briq_private.organizations on delete cascade,
  collection text check(collection in ('folders','events','crm')),
  record_id text check(length(record_id) between 1 and 500),
  body jsonb not null,
  primary key(org_id,collection,record_id)
);
alter table briq_private.workspace_records enable row level security;
revoke all on briq_private.workspace_records from public,anon,authenticated;

-- Preserve the first version's events and projects as native events and task folders.
insert into briq_private.workspace_records
select org_id,'events',id::text,jsonb_build_object('id',id,'type','event','title',title,
  'when',starts,'end',starts+interval '1 hour','body','','guests','[]'::jsonb)
from briq_private.organization_items where kind='event';
insert into briq_private.workspace_records
select org_id,'folders',id::text,jsonb_build_object('id',id,'name',title,'type','Folder','parent',null,
  'updated',floor(extract(epoch from happened)*1000),'tasks',jsonb_build_array(jsonb_build_object(
    'id',id,'title',title,'status',case when status='Planned' then 'To do' else status end,
    'assignee',coalesce((select string_agg(u.email,', ') from briq_private.organization_assignments a
      join auth.users u on u.id=a.member_id where a.item_id=i.id),''))))
from briq_private.organization_items i where kind='project';

create function public.briq_workspace_records(org uuid, changes jsonb default '[]')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  change jsonb;
  bucket text;
  key text;
  prior jsonb;
  replacement jsonb;
begin
  if not exists(select 1 from briq_private.organization_members where organization_id=org and user_id=auth.uid() and accepted for share)
    then raise exception 'Membership required' using errcode='42501'; end if;
  if jsonb_array_length(changes)>0 then
    -- Serialize patches per organization, including concurrent inserts.
    perform pg_advisory_xact_lock(hashtextextended(org::text,0));
    for change in select value from jsonb_array_elements(changes) loop
      bucket:=change->>'collection';
      key:=change->>'id';
      replacement:=nullif(change->'after','null'::jsonb);
      select body into prior from briq_private.workspace_records where org_id=org and collection=bucket and record_id=key;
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
    where org_id=org group by collection
  ) grouped),'{}');
end $$;
revoke all on function public.briq_workspace_records(uuid,jsonb) from public,anon;
grant execute on function public.briq_workspace_records(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
