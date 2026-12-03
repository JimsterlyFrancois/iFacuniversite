-- iFac real-time invalidation channel.
-- The live query exposes only table names and monotonically increasing versions;
-- application data continues to be fetched through the authenticated API.
CREATE TABLE IF NOT EXISTS public.sync_state (
  table_name text PRIMARY KEY,
  version bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.capture_ifac_sync_event()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  INSERT INTO public.sync_state(table_name, version, updated_at)
  VALUES (TG_TABLE_NAME, 1, clock_timestamp())
  ON CONFLICT (table_name)
  DO UPDATE SET version = public.sync_state.version + 1,
                updated_at = EXCLUDED.updated_at;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  target_table text;
BEGIN
  FOREACH target_table IN ARRAY ARRAY[
    'announcements','courses','documents','faculties','feedback',
    'group_members','message_groups','messages','options','personal_notes',
    'professor_assignments','professor_invites','role_assignments',
    'study_levels','subjects','universities','users'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS ifac_sync_event ON public.%I', target_table);
    EXECUTE format(
      'CREATE TRIGGER ifac_sync_event AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.capture_ifac_sync_event()',
      target_table
    );
  END LOOP;
END;
$$;

REVOKE ALL ON TABLE public.sync_state FROM PUBLIC;
REVOKE ALL ON FUNCTION public.capture_ifac_sync_event() FROM PUBLIC;
