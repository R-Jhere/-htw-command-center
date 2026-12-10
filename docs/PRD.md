# HTW COMMAND CENTER
## Complete Product Requirements Document (PRD)

**Project:** Hack The Winter — Season 2  
**Product:** HTW Command Center  
**Version:** 1.0  
**Prepared:** December 10, 2026  
**Status:** Proposed for development  
**Design:** Neo-Brutalism  
**Primary source:** HTW_Season_2_Planning_Budget_Updated (Google Sheets)  
**Development environment:** Codex + GitHub

---

# 1. PRODUCT OVERVIEW

## 1.1 What are we building?

HTW Command Center is a private, centralized, web-based management platform for organizing and operating Hack The Winter Season 2.

The platform will transform the existing Google Sheets planning system into a secure, database-backed application.

Instead of maintaining separate spreadsheets, organizers will manage everything through one website.

The platform will support:

- Event planning and configuration.
- Department management.
- Volunteer management.
- Task assignment and tracking.
- Sponsorship management.
- Budget and expenses.
- Goodies and inventory.
- Prize pool management.
- Administrative approvals.
- Document storage.
- Reports and analytics.
- User management.
- Role-based access control.
- Activity history.

The platform must support multiple authorized users collaborating without unrestricted access to every section.

## 1.2 Product strategy

Development will follow two stages.

**Stage 1 — Internal Management Platform**

Build the complete internal administrative system.

**Stage 2 — Public Hackathon Website**

Later integrate:

- Public event information.
- Participant registration.
- Team management.
- Application screening.
- Finalist confirmation.
- Payments.
- Project submissions.
- Judging.
- Results.

Stage 2 is not included in the initial development scope.

## 1.3 Primary goals

1. Replace manual spreadsheet-based operations.
2. Establish a single authoritative database.
3. Enable controlled team collaboration.
4. Track responsibilities and deadlines.
5. Improve financial transparency.
6. Organize sponsorship acquisition.
7. Manage volunteers and departments.
8. Preserve existing planning data.
9. Provide audit trails.
10. Prepare the architecture for future public website integration.

---

# 2. SOURCE DATA AND MIGRATION

## 2.1 Primary source

Google Sheet:

HTW_Season_2_Planning_Budget_Updated

The inspected workbook contains 12 worksheets:

1. Dashboard
2. Update Center
3. Event Settings
4. Budget & Expenses
5. Goodies & Inventory
6. Sponsorship CRM
7. Departments
8. Volunteers
9. Task Tracker
10. Timeline
11. Approvals
12. Prize Options

These worksheets define the initial operational scope.

## 2.2 Migration principles

The system must extract existing information rather than fabricate records.

Every imported record should retain:

- Source workbook.
- Source worksheet.
- Source row or range.
- Import batch.
- Import timestamp.
- Validation status.

The migration process must support:

- Preview.
- Data validation.
- Duplicate detection.
- Error reporting.
- Import confirmation.
- Reconciliation.
- Rollback of failed import batches.

## 2.3 Source-of-truth policy

Initial migration:

Google Sheets → PostgreSQL.

After migration:

PostgreSQL becomes the authoritative operational database.

The spreadsheet remains available as a historical reference or export destination.

Automatic two-way synchronization is not required for the initial release.

## 2.4 Important migration rules

- Empty sponsor rows must not become sponsor records.
- Empty volunteer rows must not become volunteer records.
- Planning targets must not become actual financial transactions.
- Proposed approvals must not become approved decisions.
- Formula-derived dashboard values should be recalculated by the application.
- Original source statuses should be preserved.
- Missing information must remain missing.
- Invalid rows must be flagged rather than silently corrected.

---

# 3. EVENT SETTINGS

## 3.1 Current planning data

| Setting | Value | Status |
|---|---|---|
| Event name | Hack The Winter — Season 2 | Proposed |
| Theme | Plants vs. Zombies | Proposed |
| Format | National online registration + offline finale | Proposed |
| Start date | 26 February 2027 | Tentative |
| End date | 28 February 2027 | Tentative |
| Hackathon duration | 24 hours | Proposed |
| Finalist teams | 50 | Target |
| Members per team | 4 | Target |
| Participants | 200 | Calculated |
| Registration fee | ₹500 | Proposed |
| Registration revenue | ₹100,000 | Projected |
| University support | ₹150,000 | Unconfirmed |
| Sponsorship target | ₹250,000 | Target |
| Contingency | 10% | Planning assumption |
| Prize baseline | Option B | Proposed |

## 3.2 Functional requirements

Authorized administrators must be able to edit:

- Event name.
- Event description.
- Theme.
- Dates.
- Venue.
- Duration.
- Event format.
- Finalist team target.
- Team size.
- Registration fee.
- Funding assumptions.
- Sponsorship target.
- Contingency percentage.
- Prize option.
- Event status.

## 3.3 Calculated fields

Expected participants:

Finalist teams × Members per team

Projected registration revenue:

Expected participants × Registration fee

Contingency reserve:

Budget subtotal × Contingency rate

These calculations must update automatically.

## 3.4 Date-dependent tasks

Tasks may use:

- Fixed deadlines.
- Dates relative to event start.
- Dates relative to event end.

Changing event dates must recalculate relative deadlines without modifying fixed dates.

---

# 4. USERS, AUTHENTICATION AND PERMISSIONS

## 4.1 Authentication

The platform must be private.

Public user registration is disabled.

Required features:

- Login.
- Logout.
- Secure sessions.
- Account invitations.
- Account activation.
- Account suspension.
- Password reset or equivalent recovery.
- Session expiration.
- Session revocation.

Initial Super Admin setup must be secure.

Do not hardcode administrator passwords.

## 4.2 Roles

| Role | Responsibility |
|---|---|
| Super Admin | Full platform administration |
| Admin | Delegated administration |
| Department Lead | Manage assigned departments |
| Volunteer | Access assigned tasks and information |
| Finance Manager | Manage authorized financial records |
| Sponsorship Manager | Manage sponsorship pipeline |
| Viewer | Read-only access to permitted sections |

These are proposed application roles.

## 4.3 Permission actions

Permissions must support:

- View.
- Create.
- Edit.
- Archive/delete.
- Approve.
- Export.
- Manage access.

## 4.4 Permission scopes

- All records within an authorized event.
- Assigned departments.
- Assigned records.
- Own records.

A user may have multiple roles.

Permissions must be enforced by backend middleware and service-layer checks.

## 4.5 User management

Super Admin must be able to:

- Invite users.
- Assign roles.
- Assign departments.
- Grant or revoke permissions.
- Disable accounts.
- Review access history.

## 4.6 Security

Use:

- HTTPS.
- HttpOnly cookies.
- Secure session handling.
- CSRF protection.
- Authentication rate limiting.
- Server-side authorization.
- Password hashing where password authentication is used.
- Audit logging.
- Secure environment variables.

---

# 5. APPLICATION NAVIGATION

## 5.1 Dashboard

- Overview.
- Action Center.

## 5.2 Event Management

- Event Settings.
- Departments.
- Volunteers.
- Task Tracker.
- Timeline.

## 5.3 Finance and Partnerships

- Sponsorship CRM.
- Budget & Expenses.
- Goodies & Inventory.
- Prize Options.

## 5.4 Administration

- Approvals.
- Documents.
- Reports.
- Users & Permissions.
- Activity Log.

## 5.5 System

- Profile.
- Settings.

Navigation must respect the user's permissions.

---

# 6. DASHBOARD

## 6.1 Purpose

Provide a consolidated overview of event readiness.

## 6.2 Event statistics

Display:

- Event name.
- Tentative dates.
- Event countdown.
- Finalist team target.
- Participant target.
- Registration fee.
- Event status.

## 6.3 Financial statistics

Display:

- Estimated budget.
- Projected registration revenue.
- University support assumption.
- Sponsorship target.
- Sponsorship committed.
- Sponsorship received.
- Actual expenses.
- Funding gap or surplus.

Projected and actual figures must be clearly distinguished.

## 6.4 Task statistics

Display:

- Total tasks.
- Completed tasks.
- In-progress tasks.
- Overdue tasks.
- Tasks assigned to current user.

## 6.5 Department statistics

Display:

- Total departments.
- Planned volunteer slots.
- Assigned volunteers.
- Open staffing slots.
- Departments without confirmed leads.

## 6.6 Sponsorship statistics

Display:

- Total sponsor leads.
- Requested cash.
- Committed cash.
- Received cash.
- Upcoming follow-ups.

## 6.7 Approval statistics

Display:

- Pending approvals.
- Approved decisions.
- Rejected decisions.
- Decisions requiring attention.

## 6.8 Dashboard requirements

- Live database-backed calculations.
- Permission-aware widgets.
- Clickable navigation.
- Responsive layout.
- Loading states.
- Empty states.
- No invented metrics.

---

# 7. DEPARTMENTS MANAGEMENT

## 7.1 Existing departments

| Department | Lead | Planned slots |
|---|---|---:|
| Social Media | Harshit Best | 4 |
| Design | RJ | 3 |
| Technical | Mayank Joshi | 5 |
| Logistics, Outreach & PR | RJ | 5 |
| Finance | Pragati Sanguri | 2 |
| Documentation | Nirbhay Tripathi | 2 |
| Sponsorship | Piyush Joshi | 4 |
| Registration & Participant Relations | To be appointed | 3 |
| Event Operations | To be appointed | 4 |
| Judging & Mentorship | Coordinator to be appointed | 2 |

Total planned volunteer slots: 34.

These values are from the latest inspected worksheet.

## 7.2 Department fields

- ID.
- Event ID.
- Name.
- Description.
- Responsibilities.
- Lead.
- Planned slots.
- Status.
- Created at.
- Updated at.

## 7.3 Features

- Create departments.
- Edit departments.
- Assign leads.
- Change leads.
- View department members.
- View assigned tasks.
- Track staffing.
- Archive departments.

## 7.4 Department detail page

Display:

- Department overview.
- Lead information.
- Volunteer roster.
- Assigned tasks.
- Staffing progress.
- Recent activity.

---

# 8. VOLUNTEER MANAGEMENT

## 8.1 Source fields

The existing Volunteers worksheet defines:

- Name.
- Department.
- Reporting lead.
- Role.
- Email.
- Phone.
- Assignment/shift.
- Status.
- Briefing status.
- Check-in status.
- Assignment notes.

The current sheet does not contain populated volunteer identity records.

## 8.2 Features

- Add volunteer.
- Edit volunteer.
- Assign department.
- Assign reporting lead.
- Record role.
- Record contact details.
- Assign shift.
- Track briefing.
- Track check-in.
- Search volunteers.
- Filter by department.
- Archive records.

## 8.3 Multiple assignments

One volunteer may support multiple departments.

The database should separate volunteer identity from department assignments.

## 8.4 Volunteer detail page

Display:

- Personal information.
- Department assignments.
- Reporting lead.
- Responsibilities.
- Assigned tasks.
- Briefing status.
- Check-in status.
- Activity history.

## 8.5 Volunteer access

Volunteers should see only authorized information and assigned work.

Contact information must be protected.

---

# 9. TASK TRACKER

## 9.1 Existing source

The workbook contains 16 tasks.

Phases:

- Foundation.
- Setup.
- Launch.
- Selection.
- Readiness.
- Finale.
- Closeout.

One task is marked Started.

Fifteen tasks are marked Not started.

No tasks are marked completed.

## 9.2 Task fields

- ID.
- Event ID.
- Title.
- Description.
- Phase.
- Assigned user.
- Assigned department.
- Deadline.
- Priority.
- Status.
- Date basis.
- Relative offset.
- Fixed date.
- Dependencies.
- Blockers.
- Next action.
- Comments.
- Completion timestamp.
- Created by.
- Updated by.

## 9.3 Features

- Create tasks.
- Edit tasks.
- Assign tasks.
- Update status.
- Set priority.
- Add comments.
- Record blockers.
- Add dependencies.
- Filter tasks.
- Search tasks.
- View overdue tasks.
- View personal tasks.
- Track completion.

## 9.4 Proposed task statuses

- Not started.
- In progress.
- Blocked.
- Completed.
- Cancelled.

Source values must be mapped explicitly.

## 9.5 Task views

- Table view.
- Kanban board.
- My Tasks.
- Department Tasks.
- Calendar.
- Timeline.

## 9.6 Progress calculation

Task completion percentage:

Completed tasks ÷ Total eligible tasks × 100.

The system must define how cancelled tasks affect the denominator.

---

# 10. TIMELINE

## 10.1 Existing phases

| Phase | Schedule |
|---|---|
| Foundation | 18 December 2026 |
| Setup | 22–24 December 2026 |
| Launch | 29 December 2026–3 February 2027 |
| Selection | 10–16 February 2027 |
| Readiness | 17–25 February 2027 |
| Finale | 26–28 February 2027 |
| Closeout | 7 March 2027 |

## 10.2 Features

- Phase progress.
- Chronological milestones.
- Calendar.
- Gantt-style view.
- Overdue milestones.
- Dependencies.
- Responsible departments.
- Event-relative deadline updates.

Timeline data must derive from Task Tracker records.

---

# 11. SPONSORSHIP CRM

## 11.1 Purpose

Track potential sponsors from initial research through outreach, agreements, payments, and deliverables.

## 11.2 Current source state

The current sponsorship pipeline has no populated sponsor companies.

No sponsor commitments or receipts are recorded.

## 11.3 Existing packages

| Package | Target amount | Quantity target |
|---|---:|---|
| Title Sponsor | ₹100,000 | 1 |
| Gold Sponsor | ₹50,000 | 1–2 |
| Silver Sponsor | ₹25,000 | 2 |
| Associate Sponsor | ₹15,000 | 3–4 |
| Community Partner | In-kind | Multiple |

Overall cash sponsorship target: ₹250,000.

## 11.4 Sponsor fields

- Sponsor ID.
- Organization name.
- Website.
- Industry.
- Contact person.
- Email.
- Phone.
- Package.
- Requested amount.
- Committed amount.
- Received amount.
- Pipeline stage.
- Assigned owner.
- Next follow-up.
- Notes.
- Created at.
- Updated at.

## 11.5 Proposed pipeline

- Lead identified.
- Contact initiated.
- Discussion.
- Proposal sent.
- Negotiation.
- Agreement.
- Payment pending.
- Partially received.
- Received.
- Closed.
- Declined.

These are proposed stages, not imported sponsor records.

## 11.6 Features

- Add sponsor.
- Edit sponsor.
- Assign owner.
- Record contacts.
- Track communication.
- Schedule follow-ups.
- Attach proposals.
- Attach agreements.
- Record commitments.
- Record payments.
- Track deliverables.
- Filter pipeline.
- Generate reports.

## 11.7 Financial rules

Requested ≠ Committed ≠ Received.

In-kind contributions must be tracked separately from cash.

Sponsorship targets must not be counted as confirmed revenue.

---

# 12. BUDGET AND EXPENSES

## 12.1 Existing budget

| Category | Projected amount |
|---|---:|
| Prize pool | ₹175,000 |
| Food and refreshments | ₹75,000 |
| Goodies and merchandise | ₹84,150 |
| Judge/mentor hospitality | ₹15,000 |
| Trophies/award materials | ₹10,000 |
| Subtotal | ₹359,150 |
| Contingency (10%) | ₹35,915 |
| Total budget | ₹395,065 |

## 12.2 Budget management

Required features:

- Budget categories.
- Estimated amounts.
- Approved amounts.
- Committed amounts.
- Actual expenditure.
- Remaining budget.
- Variance calculations.
- Category notes.
- Financial reports.

## 12.3 Expense management

Each expense should contain:

- Expense ID.
- Budget category.
- Description.
- Vendor/payee.
- Amount.
- Invoice reference.
- Receipt.
- Expense status.
- Payment date.
- Submitted by.
- Approved by.
- Created at.
- Updated at.

## 12.4 Expense workflow

Proposed workflow:

Draft → Submitted → Approved → Paid.

Rejected and cancelled states should also be supported.

## 12.5 Contingency

The contingency rate must be editable.

The reserve must not be counted as spent until actual expenses are recorded.

## 12.6 Funding scenario

Current assumptions:

- University support: ₹150,000.
- Projected registration revenue: ₹100,000.
- Sponsorship target: ₹250,000.

Indicative total resources: ₹500,000.

Estimated budget: ₹395,065.

Indicative surplus: ₹104,935.

These figures are projections.

## 12.7 Financial safeguards

- Decimal-safe money calculations.
- Authorization checks.
- Expense approval history.
- No silent overwriting of payment records.
- Audit logs.
- Clear distinction between projected and received funding.

---

# 13. GOODIES AND INVENTORY

## 13.1 Current estimates

| Item | Quantity | Rate | Total |
|---|---:|---:|---:|
| Spiral notebooks | 200 | ₹35 | ₹7,000 |
| ID cards | 200 | ₹68 | ₹13,600 |
| Keyrings | 200 | ₹20 | ₹4,000 |
| Bags | 200 | ₹12 | ₹2,400 |
| T-shirts | 200 | ₹208 | ₹41,600 |
| Certificates | 200 | ₹7 | ₹1,400 |
| Additional T-shirts | 50 | ₹215 | ₹10,750 |
| Additional ID cards | 50 | ₹68 | ₹3,400 |
| Total | | | ₹84,150 |

## 13.2 Source quotation

Reference rates are based on Dipmala Print House invoice INV-362, dated October 25, 2026.

A fresh quotation is required before ordering.

## 13.3 Features

- Manage inventory items.
- Calculate required quantities.
- Track suppliers.
- Track orders.
- Record received units.
- Record issued units.
- Calculate available stock.
- Monitor shortages.
- Record delivery dates.
- Maintain movement history.

## 13.4 Inventory calculations

Quantity on hand:

Received quantity − Issued quantity.

Still to order:

Required quantity − Ordered quantity, with a lower bound of zero for display.

The implementation must handle cancellations and adjustments without double-counting.

---

# 14. PRIZE OPTIONS

## 14.1 Existing options

| Award | Option A | Option B |
|---|---:|---:|
| Overall Winner | ₹100,000 | ₹70,000 |
| First Runner-up | ₹60,000 | ₹50,000 |
| Second Runner-up | ₹40,000 | ₹30,000 |
| Track Prize 1 | ₹5,000 | ₹5,000 |
| Track Prize 2 | ₹5,000 | ₹5,000 |
| Track Prize 3 | ₹5,000 | ₹5,000 |
| Track Prize 4 | ₹5,000 | ₹5,000 |
| Special Jury Award | ₹5,000 | ₹5,000 |
| Total | ₹225,000 | ₹175,000 |

Option B is the current proposed baseline.

## 14.2 Features

- View prize options.
- Edit award amounts.
- Select baseline.
- Recalculate budget.
- Track approvals.
- Preserve change history.

Changing the prize option must not imply administrative approval.

---

# 15. APPROVALS

## 15.1 Existing approval topics

The source contains 14 approval rows, covering:

- Event dates.
- Venue and capacity.
- University support.
- Accommodation.
- Prize pool.
- Registration fee.
- Food and refreshments.
- Internet and power backup.
- Medical and security.
- External sponsorship.
- Goodies and merchandise.
- Documentation lead.
- Public registration launch.
- HTW Command Center.

Most are marked Pending.

The Documentation lead row is marked Updated, not formally Approved.

## 15.2 Approval fields

- ID.
- Event ID.
- Title.
- Current proposal.
- Responsible person.
- Decision.
- Remarks.
- Status.
- Decision date.
- Supporting documents.
- Created at.
- Updated at.

## 15.3 Features

- Create approval requests.
- Assign responsible persons.
- Record decisions.
- Add remarks.
- Attach documents.
- Track pending approvals.
- Display approval history.
- Restrict approval actions.

---

# 16. DOCUMENT MANAGEMENT

## 16.1 Document categories

- Director proposals.
- Sponsorship decks.
- Sponsorship agreements.
- Vendor quotations.
- Invoices.
- Receipts.
- Permission letters.
- Rules and policies.
- Meeting notes.
- Event reports.

## 16.2 Features

- Upload.
- View.
- Download.
- Associate with records.
- Categorize.
- Search.
- Restrict access.
- Track upload history.
- Validate file types and sizes.

Use private file storage.

Do not expose private documents through unrestricted public URLs.

---

# 17. REPORTS

## 17.1 Required reports

- Event overview.
- Budget summary.
- Expense report.
- Sponsorship pipeline.
- Sponsorship receipts.
- Department staffing.
- Volunteer assignments.
- Task progress.
- Overdue tasks.
- Inventory status.
- Approval status.

## 17.2 Exports

- CSV.
- Printable report views.
- Permission-aware data exports.

PDF reports may be added after the initial release.

---

# 18. ACTION CENTER AND NOTIFICATIONS

## 18.1 Action Center

Display:

- My tasks.
- Overdue tasks.
- Upcoming deadlines.
- Sponsor follow-ups.
- Pending approvals.
- Blockers.
- Staffing gaps.

## 18.2 Future notifications

Potential integrations:

- Email reminders.
- Scheduled summaries.
- Deadline notifications.
- Event-day alerts.

No email delivery provider is assumed to be configured.

---

# 19. NEO-BRUTALIST DESIGN SYSTEM

## 19.1 Visual identity

The application should use professional Neo-Brutalism.

It should feel:

- Bold.
- Creative.
- Energetic.
- Organized.
- Accessible.
- Consistent.

Administrative readability takes priority over decorative effects.

## 19.2 Color palette

| Token | Hex |
|---|---|
| Cream canvas | #F7F3E8 |
| Ink black | #171717 |
| Acid lime | #C7F36B |
| Electric yellow | #FFCC4D |
| Bubblegum pink | #F9A8D4 |
| Sky blue | #A5C9FF |
| White surface | #FFFFFF |

## 19.3 Typography

Proposed:

- Space Grotesk for headings.
- Inter for body text and data.

## 19.4 Design rules

- Strong 2–3px borders.
- Hard-offset shadows.
- Mostly square or slightly rounded corners.
- Bold headings.
- Clear spacing.
- Minimal gradients.
- Limited animation.
- High-contrast text.
- Consistent status colors.
- Keyboard accessibility.

## 19.5 Components

Create reusable:

- Sidebar.
- Header.
- Breadcrumbs.
- Stat cards.
- Tables.
- Forms.
- Buttons.
- Dialogs.
- Drawers.
- Status indicators.
- Filters.
- Search fields.
- Date pickers.
- File uploads.
- Charts.
- Toasts.
- Loading skeletons.
- Empty states.
- Error states.
- Pagination.

## 19.6 Responsive design

Desktop-first, but usable on mobile and tablet.

Large tables should support horizontal scrolling where necessary.

---

# 20. TECHNICAL STACK

The following stack is proposed for implementation.

| Layer | Technology |
|---|---|
| Frontend | React + Vite + TypeScript |
| Styling | Tailwind CSS |
| UI library | shadcn/ui |
| Backend | Node.js + Express + TypeScript |
| Database | PostgreSQL |
| ORM | Prisma |
| Validation | Zod |
| Data fetching | TanStack Query |
| Tables | TanStack Table |
| Charts | Recharts |
| Authentication | Secure server-managed sessions |
| Storage | Private S3-compatible storage |
| Testing | Vitest + integration tests + Playwright |
| Version control | GitHub |

## 20.1 Architecture principles

- Modular monorepo.
- Shared types and validation schemas.
- Versioned REST APIs.
- Service-layer business logic.
- Server-side authorization.
- Database migrations.
- Transactional financial updates.
- Structured logging.
- Audit trails.
- Environment-based configuration.

---

# 21. REPOSITORY STRUCTURE

Proposed:

```text
htw-command-center/
├── apps/
│   ├── web/
│   │   └── src/
│   │       ├── app/
│   │       ├── components/
│   │       ├── features/
│   │       ├── hooks/
│   │       ├── lib/
│   │       └── styles/
│   └── api/
│       └── src/
│           ├── modules/
│           │   ├── auth/
│           │   ├── users/
│           │   ├── permissions/
│           │   ├── events/
│           │   ├── departments/
│           │   ├── volunteers/
│           │   ├── tasks/
│           │   ├── sponsorships/
│           │   ├── finance/
│           │   ├── inventory/
│           │   ├── prizes/
│           │   ├── approvals/
│           │   ├── documents/
│           │   └── reports/
│           ├── middleware/
│           └── config/
├── packages/
│   ├── shared/
│   └── ui/
├── prisma/
│   ├── schema.prisma
│   ├── migrations/
│   └── seed/
├── scripts/
│   └── import/
├── docs/
├── tests/
└── README.md
```

---

# 22. DATABASE SCHEMA

The following describes the proposed logical schema. Exact Prisma types, indexes, and constraints must be finalized during implementation.

## 22.1 Authentication

### users

- id
- name
- email
- password_hash
- status
- created_at
- updated_at

### sessions

- id
- user_id
- token_hash
- expires_at
- revoked_at
- created_at

### invitations

- id
- email
- invited_by
- token_hash
- expires_at
- accepted_at
- status

### roles

- id
- name
- description

### permissions

- id
- module
- action
- scope

### user_roles

- id
- user_id
- role_id
- event_id

### role_permissions

- id
- role_id
- permission_id

### user_permission_overrides

- id
- user_id
- permission_id
- effect
- event_id

## 22.2 Events

### events

- id
- name
- theme
- start_date
- end_date
- duration_hours
- format
- venue
- status
- created_at
- updated_at

### event_settings

- id
- event_id
- finalist_team_target
- members_per_team
- registration_fee
- university_support_assumption
- sponsorship_target
- contingency_rate
- selected_prize_option_id

## 22.3 Departments and volunteers

### departments

- id
- event_id
- name
- description
- responsibilities
- lead_user_id
- planned_slots
- status

### volunteers

- id
- event_id
- user_id
- name
- email
- phone
- status
- briefing_status
- check_in_status

### volunteer_assignments

- id
- volunteer_id
- department_id
- reporting_lead_id
- role
- shift
- notes
- active

## 22.4 Tasks

### task_phases

- id
- event_id
- name
- sort_order

### tasks

- id
- event_id
- phase_id
- title
- description
- assigned_user_id
- assigned_department_id
- deadline
- date_basis
- offset_days
- fixed_date
- status
- priority
- next_action
- blocker
- completed_at

### task_dependencies

- task_id
- depends_on_task_id

### task_comments

- id
- task_id
- author_id
- content
- created_at

## 22.5 Sponsorship

### sponsors

- id
- event_id
- organization_name
- website
- industry
- owner_id
- stage
- notes

### sponsor_contacts

- id
- sponsor_id
- name
- email
- phone
- position

### sponsorship_packages

- id
- event_id
- name
- target_amount
- target_quantity
- contribution_type

### sponsorship_opportunities

- id
- sponsor_id
- package_id
- requested_amount
- committed_amount
- stage
- next_follow_up

### sponsorship_payments

- id
- opportunity_id
- amount
- received_at
- reference
- recorded_by

### sponsor_activities

- id
- sponsor_id
- actor_id
- activity_type
- description
- occurred_at

### sponsor_deliverables

- id
- opportunity_id
- title
- status
- due_date

## 22.6 Finance

### budget_categories

- id
- event_id
- name
- projected_amount
- approved_amount
- status

### expenses

- id
- event_id
- budget_category_id
- description
- amount
- vendor_id
- status
- invoice_reference
- payment_date
- created_by
- approved_by

### vendors

- id
- name
- contact_details
- notes

### funding_sources

- id
- event_id
- source_type
- expected_amount
- confirmed_amount
- received_amount
- status

## 22.7 Inventory

### inventory_items

- id
- event_id
- name
- unit
- base_quantity
- extra_quantity
- base_unit_rate
- extra_unit_rate

### inventory_orders

- id
- item_id
- vendor_id
- quantity
- status
- expected_delivery

### inventory_movements

- id
- item_id
- movement_type
- quantity
- reference
- created_by
- created_at

## 22.8 Additional tables

- prize_options
- prize_awards
- approval_requests
- approval_decisions
- documents
- document_links
- audit_logs
- import_batches
- imported_records

Use proper primary keys, foreign keys, uniqueness constraints, and indexes.

Money must use decimal-safe storage and arithmetic.

---

# 23. API ARCHITECTURE

All endpoints below are proposed contracts.

## 23.1 Authentication

```text
POST /api/v1/auth/login
POST /api/v1/auth/logout
GET  /api/v1/auth/me
POST /api/v1/invitations
POST /api/v1/invitations/accept
```

## 23.2 Events

```text
GET   /api/v1/events
GET   /api/v1/events/:id
PATCH /api/v1/events/:id
GET   /api/v1/events/:id/settings
PATCH /api/v1/events/:id/settings
```

## 23.3 Departments

```text
GET    /api/v1/events/:id/departments
POST   /api/v1/events/:id/departments
GET    /api/v1/departments/:id
PATCH  /api/v1/departments/:id
DELETE /api/v1/departments/:id
```

## 23.4 Volunteers

```text
GET   /api/v1/events/:id/volunteers
POST  /api/v1/events/:id/volunteers
GET   /api/v1/volunteers/:id
PATCH /api/v1/volunteers/:id
POST  /api/v1/volunteers/:id/assignments
```

## 23.5 Tasks

```text
GET   /api/v1/events/:id/tasks
POST  /api/v1/events/:id/tasks
GET   /api/v1/tasks/:id
PATCH /api/v1/tasks/:id
POST  /api/v1/tasks/:id/comments
GET   /api/v1/events/:id/timeline
```

## 23.6 Sponsorship

```text
GET   /api/v1/events/:id/sponsors
POST  /api/v1/events/:id/sponsors
GET   /api/v1/sponsors/:id
PATCH /api/v1/sponsors/:id
POST  /api/v1/sponsors/:id/activities
POST  /api/v1/sponsorship-opportunities
POST  /api/v1/sponsorship-payments
```

## 23.7 Finance

```text
GET   /api/v1/events/:id/budget
GET   /api/v1/events/:id/expenses
POST  /api/v1/events/:id/expenses
PATCH /api/v1/expenses/:id
POST  /api/v1/expenses/:id/approve
GET   /api/v1/events/:id/financial-summary
```

## 23.8 API conventions

- JSON.
- Versioned endpoints.
- Authentication by default.
- Server-side authorization.
- Validation.
- Pagination.
- Standard HTTP errors.
- Request IDs.
- Audit logging for sensitive mutations.
- Idempotency safeguards for financial operations.

---

# 24. SPREADSHEET IMPORT MAPPING

| Worksheet | Destination |
|---|---|
| Dashboard | Derived dashboard |
| Update Center | Action Center/navigation |
| Event Settings | events, event_settings |
| Budget & Expenses | budget_categories, expenses |
| Goodies & Inventory | inventory_items, orders |
| Sponsorship CRM | sponsors, packages, opportunities |
| Departments | departments |
| Volunteers | volunteers, assignments |
| Task Tracker | tasks, phases |
| Timeline | Derived timeline |
| Approvals | approval_requests |
| Prize Options | prize_options, awards |

## 24.1 Migration acceptance

Verify:

- Event settings match source.
- Budget equals ₹395,065 under current assumptions.
- Goodies equal ₹84,150.
- Prize Option A equals ₹225,000.
- Prize Option B equals ₹175,000.
- Ten departments are imported.
- Sixteen tasks are imported.
- No fictional sponsors are imported.
- No blank volunteers are imported.
- Approval statuses are preserved.

---

# 25. SECURITY AND PRIVACY

Required:

- HTTPS.
- Secure cookies.
- CSRF protection.
- Rate limiting.
- Password hashing.
- Backend RBAC.
- Input validation.
- Private file storage.
- Safe file uploads.
- Structured logging.
- Audit history.
- Environment-based secrets.
- Database backups.
- Restricted exports.
- Protection of volunteer contact details.

Direct API calls must not bypass permission checks.

---

# 26. PERFORMANCE AND RELIABILITY

Proposed engineering requirements:

- Responsive common pages.
- Paginated data tables.
- Indexed search fields.
- Efficient dashboard queries.
- Transactional multi-record updates.
- Consistent financial calculations.
- Recoverable imports.
- Clear error feedback.
- Documented backup and recovery procedures.

Do not claim unmeasured uptime or performance guarantees.

---

# 27. TESTING

## 27.1 Unit tests

Test:

- Registration revenue.
- Budget totals.
- Contingency.
- Inventory calculations.
- Task progress.
- Relative deadlines.
- Permission evaluation.

## 27.2 Integration tests

Test:

- Authentication.
- Session management.
- CRUD operations.
- Department assignments.
- Sponsor payments.
- Expense approval.
- Import transactions.
- Audit logging.

## 27.3 End-to-end tests

Test:

1. Super Admin logs in.
2. Admin invites a department lead.
3. Lead accesses assigned department.
4. Lead adds a volunteer.
5. Lead assigns a task.
6. Volunteer views assigned task.
7. Volunteer updates an authorized task.
8. Unauthorized user cannot edit restricted data.
9. Finance user records an expense.
10. Dashboard reflects the change.

---

# 28. DEVELOPMENT ROADMAP

## Milestone 0 — Foundation

- Monorepo.
- Frontend.
- Backend.
- Database.
- Prisma.
- Environment configuration.
- Shared types.
- Design tokens.
- Development scripts.
- CI checks.

## Milestone 1 — Authentication and Admin UI

- Neo-Brutalist layout.
- Sidebar.
- Dashboard.
- Login.
- Logout.
- Invitations.
- Users.
- Roles.
- Permissions.
- Event settings.

## Milestone 2 — Departments, Volunteers and Tasks

- Department CRUD.
- Volunteer CRUD.
- Department assignments.
- Task tracker.
- Task comments.
- Timeline.
- Personal tasks.

## Milestone 3 — Sponsorship and Finance

- Sponsor CRM.
- Sponsorship packages.
- Contact history.
- Follow-ups.
- Commitments.
- Payments.
- Budget.
- Expenses.
- Financial summaries.

## Milestone 4 — Inventory and Administration

- Goodies inventory.
- Vendor tracking.
- Prize options.
- Approvals.
- Documents.
- Reports.
- Activity logs.

## Milestone 5 — Migration and Deployment

- Spreadsheet importer.
- Validation.
- Reconciliation.
- Security tests.
- End-to-end tests.
- Production configuration.
- Backup documentation.
- Deployment guide.

---

# 29. ACCEPTANCE CRITERIA

The internal portal is functionally ready when:

1. Authentication works securely.
2. Roles and permissions are enforced.
3. Event settings can be managed.
4. Dashboard uses real database values.
5. Departments can be managed.
6. Volunteers can be assigned.
7. Tasks can be tracked.
8. Timeline updates automatically.
9. Sponsorship records can be managed.
10. Financial records distinguish actuals and projections.
11. Inventory calculations are accurate.
12. Approvals can be recorded.
13. Audit logs capture sensitive changes.
14. Spreadsheet migration reconciles.
15. UI is responsive.
16. Automated tests pass.
17. Setup and deployment are documented.

---

# 30. OPEN DECISIONS AND UNCONFIRMED INFORMATION

Do not fabricate:

- Approved event dates.
- Confirmed venue.
- University funding.
- Sponsor commitments.
- Sponsor contacts.
- Volunteer identities.
- Actual registration collections.
- Actual expenses.
- Vendor orders.
- Final prize authorization.
- Hosting provider.
- Production domain.
- Email provider.
- Storage provider.
- Initial Super Admin identity.
- Retention policy.

These must be configured or approved later.

---

# 31. CODEX IMPLEMENTATION INSTRUCTIONS

Codex must:

1. Inspect the repository first.
2. Use this PRD as the master requirements source.
3. Extract initial data from the actual spreadsheet.
4. Never invent operational records.
5. Build reusable Neo-Brutalist UI components.
6. Implement real database persistence.
7. Use secure authentication.
8. Enforce backend permissions.
9. Preserve financial data accuracy.
10. Implement modules in milestones.
11. Run tests.
12. Fix identified errors.
13. Document environment variables.
14. Document setup and deployment.
15. Report incomplete functionality accurately.
16. Avoid unrelated repository modifications.
17. Preserve future public website integration capability.

**End goal:** Deliver a secure, auditable, visually distinctive, database-backed hackathon management platform that replaces fragmented spreadsheet operations with a unified internal command center.

---

**END OF PRD — VERSION 1.0**