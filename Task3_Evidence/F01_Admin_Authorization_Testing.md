# CodeAlpha Task 3 - Security Testing

## Finding F-01: Missing Admin Authorization

### Fix Applied
- Added adminMiddleware to protect admin routes.
- Admin login remains publicly accessible.
- Protected routes require a valid JWT.
- JWT role must be admin.
- Missing, invalid, or expired tokens are rejected.
- Customer tokens are denied admin access.

### Runtime Testing Results

| Test | Expected | Actual | Result |
|---|---:|---:|---|
| No token - Admin Dashboard | 401 | 401 | PASS |
| No token - Admin Orders | 401 | 401 | PASS |
| No token - Admin Users | 401 | 401 | PASS |
| Invalid token - Dashboard | 401 | 401 | PASS |
| Invalid token - Orders | 401 | 401 | PASS |
| Customer token - Admin Dashboard | 403 | 403 | PASS |
| Valid admin token - Dashboard | 200 | 200 | PASS |

### Code Verification
- Admin middleware verifies JWT signatures.
- Admin role is checked before protected routes execute.
- JWT secret is read from the environment.

### Status
F-01 authorization controls implemented and runtime tested. All recorded authorization tests passed.
