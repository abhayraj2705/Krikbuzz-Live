# API

Send and receive JSON. Authenticated calls need `Authorization: Bearer <token>`. Tokens last 24 hours.

Every error looks like this:

```json
{ "error": { "code": "EMAIL_TAKEN", "message": "An account with this email already exists." } }
```

| Endpoint | Auth | Success | Errors |
|---|---|---|---|
| `GET /api/health` | none | 200 `{"status":"ok"}` | |
| `POST /api/auth/signup` `{email, password, name}` | none | 201 `{token, user}` | 400, 409 `EMAIL_TAKEN` |
| `POST /api/auth/login` `{email, password}` | none | 200 `{token, user}` | 400, 401 `BAD_CREDENTIALS`, 429 `TOO_MANY_ATTEMPTS` |
| `POST /api/matches/demo/simulate` | admin | 200 `{matchId, status}` | 401 `UNAUTHENTICATED`, 403 `ADMIN_ONLY`, 404 |

`user` is `{id, email, name, role}`, where `role` is `fan` or `admin`. Signup always creates a fan.

Bodies over 10 KB get 413 `BODY_TOO_LARGE`. The remaining endpoints are added here as each phase builds them.
