# Verification checklist

Mocked tests exercise validation and processing. The deployed checks below require separate evidence.

Local verification on Windows passed 13 tests, formatting, lint, TypeScript checks, the API and frontend builds, and Terraform validation across the five stacks.

| Requirement                               | Current evidence                                                                                                                        |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Azure frontend and cross-cloud HTTPS API  | Frontend and API build locally. Live smoke test pending.                                                                                |
| Firestore persistence                     | Firestore adapter implemented. A real photo record is pending.                                                                          |
| Event-triggered serverless function       | Worker and Eventarc trigger defined. Live delivery pending.                                                                             |
| Private object storage                    | Bucket policies defined. A denied unauthenticated request to a real object is pending.                                                  |
| Secrets                                   | Secret Manager resource and scoped runtime access defined. Live runtime operation pending.                                              |
| Microsoft sign-in and validation          | Entra API scope, v2 tokens, delegated permission, and localhost redirects confirmed. Personal-account sign-in in production is pending. |
| GA4 custom event                          | Event implemented. Actual stream, Measurement ID, and Realtime verification are pending.                                                |
| Terraform and remote state                | Bootstrap bucket created and `bootstrap/default.tfstate` verified remotely.                                                             |
| GitHub OIDC, PR plan, and main deployment | Workflows implemented. Real workflow results are pending.                                                                               |
