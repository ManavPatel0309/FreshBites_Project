# CodeAlpha Task 3 - Security Testing

## Finding F-03: Plaintext Admin Password Fallback

### Fix Applied
- Added bcrypt hash-format validation for admin passwords.
- Rejects admin records that do not contain a bcrypt hash.
- Uses bcryptjs.compare() to verify submitted passwords.
- Rejects invalid admin credentials with HTTP 401.
- Uses process.env.JWT_SECRET for token generation.
- Added express-rate-limit to the public admin login route.

### Rate Limiting Configuration
- Maximum attempts: 5
- Time window: 15 minutes
- Excess requests receive HTTP 429.
- Limiter is applied specifically to the admin login route.

### Runtime Testing Results

| Test | Result |
|---|---|
| Valid admin login | PASS |
| Incorrect admin password | HTTP 401 - PASS |
| Non-existent admin account | HTTP 401 - PASS |
| Admin dashboard after valid login | HTTP 200 - PASS |
| Rate limiter attempts 1-5 | HTTP 200 - PASS |
| Rate limiter attempt 6 | HTTP 429 - PASS |

### Additional Code Verification

| Check | Result |
|---|---|
| Bcrypt hash-format validation | PASS - Code reviewed |
| Bcrypt password comparison | PASS - Code reviewed |
| User registration password hashing | PASS - Code reviewed |
| Environment-based JWT secret | PASS - Code reviewed |
| Admin route syntax | PASS |
| Rate limiter package installed | PASS |

### Testing Note
The six-request rate-limit test was performed using an isolated Express test server with the same rate-limit configuration. The actual admin endpoint was not deliberately flooded.

### Status
F-03 security controls implemented. Invalid-login tests and isolated rate-limiter test passed.
