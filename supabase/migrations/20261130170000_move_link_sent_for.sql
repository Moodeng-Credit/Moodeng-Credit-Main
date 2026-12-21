-- "Want to move your call?" card (messengerBookingBot.handleMoveAsk): sent once per booking. Holds the
-- booking uid it was sent for.
alter table public.users add column if not exists move_link_sent_for text;
