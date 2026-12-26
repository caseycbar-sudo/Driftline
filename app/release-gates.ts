/**
 * Release gates require a reviewed source change to open. The live site does
 * not collect applicant data before privacy/retention review, nor allow a mock
 * accounting destination to be enabled by a production environment variable.
 * Dedicated local review worktrees retain their synthetic-only preview.
 */
export const PUBLIC_CHEF_APPLICATIONS_OPEN = false;
export const ACCOUNTING_LOCAL_MOCK_OPEN = false;
