-- Auth project. Invitations live in Briq and require a confirmed recipient.
create schema if not exists briq_private;
create table briq_private.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  owner_id uuid not null references auth.users(id) on delete restrict
);
create table briq_private.organization_members (
  organization_id uuid references briq_private.organizations on delete cascade,
  user_id uuid references auth.users on delete cascade,
  accepted boolean not null default false,
  primary key (organization_id,user_id)
);
create index organization_members_by_user on briq_private.organization_members(user_id);
alter table briq_private.organizations enable row level security;
alter table briq_private.organization_members enable row level security;
revoke all on briq_private.organizations, briq_private.organization_members from public, anon, authenticated;

create function public.briq_organizations(operation text default 'list', org uuid default null, input text default '')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  recipient uuid;
begin
  if actor is null then raise exception 'Sign in required'; end if;
  case operation
    when 'create' then
      insert into briq_private.organizations(name,owner_id) values(trim(input),actor)
        returning id into org;
      insert into briq_private.organization_members values(org,actor,true);
    when 'invite', 'remove' then
      if not exists(select 1 from briq_private.organizations where id=org and owner_id=actor)
        then raise exception 'Owner required'; end if;
      if operation='invite' then
        select id into recipient from auth.users where lower(email)=lower(trim(input))
          and email_confirmed_at is not null and deleted_at is null;
        if recipient is not null and recipient<>actor then
          insert into briq_private.organization_members values(org,recipient,false) on conflict do nothing;
        end if;
      else
        delete from briq_private.organization_members where organization_id=org and user_id=input::uuid and user_id<>actor;
      end if;
    when 'accept' then
      update briq_private.organization_members set accepted=true where organization_id=org and user_id=actor and not accepted;
      if not found then raise exception 'Invitation unavailable'; end if;
    when 'decline' then
      delete from briq_private.organization_members where organization_id=org and user_id=actor and not accepted;
    when 'list' then null;
    else raise exception 'Unknown operation';
  end case;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',o.id,'name',o.name,'owner',o.owner_id=actor,'accepted',mine.accepted,
    'inviter',creator.email,
    'members',case when mine.accepted then (
      select jsonb_agg(jsonb_build_object('id',m.user_id,'email',u.email,'owner',m.user_id=o.owner_id,'accepted',m.accepted)
        order by m.user_id=o.owner_id desc,u.email)
      from briq_private.organization_members m join auth.users u on u.id=m.user_id
      where m.organization_id=o.id and (m.accepted or o.owner_id=actor)
    ) end) order by o.name,o.id)
    from briq_private.organization_members mine join briq_private.organizations o on o.id=mine.organization_id
    join auth.users creator on creator.id=o.owner_id where mine.user_id=actor),'[]'::jsonb);
end $$;
revoke all on function public.briq_organizations(text,uuid,text) from public, anon;
grant execute on function public.briq_organizations(text,uuid,text) to authenticated;
