-- Enable Realtime for public.notifications so clients receive INSERT events
ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
