# Sprint SMS – delivery issue (Moodeng Credit)

**Account / API ID:** BuildingCreditAsiaLLC04084909
**Destination:** Philippines, +63 956 996 7993 (team member's phone; she receives SMS from our current provider normally)
**Sender ID:** Moodeng

## How we call the API

Plain HTTPS GET, exactly as your team sent us on WhatsApp (API doc v3.0):

```
GET https://pxapi.sprintsmsservice.com/api/SendSms
    ?api_id=BuildingCreditAsiaLLC04084909
    &api_password=<our API password>
    &sms_type=T            (transactional)
    &encoding=T            (text)
    &sender_id=Moodeng
    &phonenumber=639569967993
    &textmessage=<URL-encoded message>
```

Every call returns HTTP 200 and:

```json
{"message_id": <id>, "status": "S", "remarks": "Message Submitted", "phonenumber": "639569967993"}
```

## The problem

All 4 messages were accepted ("Message Submitted"), but **none were received** on the phone.

| # | Sent (Bangkok time) | Text | message_id | Result |
|---|---|---|---|---|
| 1 | 23 Oct, 20:06 | Test | 2026102313062642600 | Submitted, not received |
| 2 | 23 Oct, 23:10 | Moodeng test 2 | 2026102316103116300 | Submitted, not received |
| 3 | 26 Oct, 16:17 | Moodeng test 3 | 2026102609170546900 | Submitted, not received |
| 4 | 26 Oct, 19:41 | Your Moodeng verification code is 482913. Do not share this code. | 2026102612414777500 | Submitted, waiting for confirmation |

## Questions for Sprint

1. What is the delivery status (DLR) of the message_ids above? Did they reach the PH operator, or get stopped at your side?
2. Is the sender ID **"Moodeng"** registered/approved for the Philippines? If not, what do we need to submit, and which sender is used until then?
3. What is our account balance? The portal showed $0. Do we need to top up before messages are delivered, and how?
4. `CheckBalance` and `GetDeliveryStatus` return **404** on `pxapi.sprintsmsservice.com`. Which URL should we use for them?
5. Do OTP messages need a specific `sms_type` or an approved template for the Philippines?
