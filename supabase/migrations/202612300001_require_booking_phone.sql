begin;

-- The three-argument function validates the phone number and calls the
-- existing transactional booking function as its owner.
revoke execute on function public.request_booking(text, timestamptz)
  from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
