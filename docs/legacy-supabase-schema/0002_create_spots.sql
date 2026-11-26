CREATE TABLE public.spots (
  id text PRIMARY KEY,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);
GRANT SELECT ON public.spots TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.spots TO authenticated;
GRANT ALL ON public.spots TO service_role;
ALTER TABLE public.spots ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Spots are publicly readable" ON public.spots FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Admins insert spots" ON public.spots FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'admin') AND created_by = auth.uid());
CREATE POLICY "Admins update spots" ON public.spots FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Admins delete spots" ON public.spots FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'admin'));