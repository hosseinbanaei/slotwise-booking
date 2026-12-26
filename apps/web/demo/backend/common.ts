/**
 * The server turns some actions off for demo accounts because visitors share them. Here each
 * visitor has a private copy, so inviting and removing team members is allowed.
 */
export * from "../../../api/dist/src/common.js";
export const forbidDemo = (_auth: { isDemo: boolean }) => {};
