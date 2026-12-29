-- Install on the Briq Auth project. File permissions store immutable user IDs.
create function public.briq_sharing_recipient(recipient_email text)
returns uuid language sql stable security definer set search_path = ''
as $$
  select id from auth.users
  where auth.uid() is not null and coalesce((auth.jwt()->>'is_anonymous')::boolean,false) = false
    and lower(email) = lower(trim(recipient_email))
    and email_confirmed_at is not null and deleted_at is null and not is_anonymous
  limit 1
$$;
revoke all on function public.briq_sharing_recipient(text) from public, anon;
grant execute on function public.briq_sharing_recipient(text) to authenticated;
