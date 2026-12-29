-- Apply on the Auth project before deploying the onboarding client.
-- Preserve legacy duplicates in metadata, reserving their spelling for the oldest account.
create schema if not exists briq_private;
create table briq_private.onboarding_names (
  user_id uuid primary key references auth.users(id) on delete cascade,
  handle text not null unique check (handle ~ '^[a-z0-9_]{3,32}$')
);
alter table briq_private.onboarding_names enable row level security;
revoke all on briq_private.onboarding_names from public, anon, authenticated;

-- Reserve the handle in the same transaction as the metadata update.
create function briq_private.sync_onboarding_name()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  candidate text := lower(new.raw_user_meta_data #>> '{briq_onboarding,username}');
begin
  if new.deleted_at is not null or new.is_anonymous or candidate is null then
    delete from briq_private.onboarding_names where user_id = new.id;
  elsif candidate ~ '^[a-z0-9_]{3,32}$' then
    insert into briq_private.onboarding_names(user_id,handle) values(new.id,candidate)
    on conflict (user_id) do update set handle=excluded.handle;
  else
    raise exception 'Invalid onboarding username';
  end if;
  return new;
end
$$;
revoke all on function briq_private.sync_onboarding_name() from public, anon, authenticated;

create trigger briq_onboarding_name_insert after insert on auth.users
for each row when (new.raw_user_meta_data #>> '{briq_onboarding,username}' is not null)
execute function briq_private.sync_onboarding_name();
create trigger briq_onboarding_name_update after update on auth.users
for each row when (
  lower(old.raw_user_meta_data #>> '{briq_onboarding,username}') is distinct from
  lower(new.raw_user_meta_data #>> '{briq_onboarding,username}')
  or old.deleted_at is distinct from new.deleted_at
)
execute function briq_private.sync_onboarding_name();

insert into briq_private.onboarding_names(user_id,handle)
select id,lower(raw_user_meta_data #>> '{briq_onboarding,username}')
from auth.users where deleted_at is null and not is_anonymous
  and raw_user_meta_data #>> '{briq_onboarding,username}' ~ '^[a-zA-Z0-9_]{3,32}$'
order by created_at,id on conflict (handle) do nothing;

create function public.briq_username_available(candidate text)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
    and not coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
    and coalesce(candidate ~ '^[a-zA-Z0-9_]{3,32}$',false)
    and not exists (
      select 1 from briq_private.onboarding_names
      where handle=lower(candidate) and user_id<>auth.uid()
    )
$$;
revoke all on function public.briq_username_available(text) from public, anon;
grant execute on function public.briq_username_available(text) to authenticated;
