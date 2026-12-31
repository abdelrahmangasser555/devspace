export {
  HIDDEN_DIR,
  HIDDEN_DIRS,
  LAYOUT,
  VIRTUAL_ROOT,
  WORKSPACE_LIMITS,
  layoutEnv,
  type SleepState,
} from "./layout.js";
export { WorkspaceError, assertSafeUserId, userWorkspaceRoot, workspaceBase } from "./host.js";
export { isProjectRelative, virtualPath, virtualToRelative } from "./virtual.js";
export { isInside, resolveInside } from "./resolve.js";
export { doctor, type DoctorIssue, type DoctorReport } from "./doctor.js";
export { markSleeping, resetSleepState, simulateWake, sleepStateFor, type WakeResult } from "./sleep.js";
