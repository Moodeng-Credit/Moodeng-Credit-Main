-- "Cash out", not "Cash out abroad": since 2027-01-02 it is for everyone (George). The team post says it the new way; the old
-- way stays known, for posts that are already there.
update public.team_post_rules
   set pattern = '^(💵 Wants to cash out( abroad)? · |🔒 Cash-out ready to sell · |🧾 Cash-out received · |🚨 Cash-out released before they confirmed · )',
       label = 'cash out'
 where label = 'cash out abroad';
