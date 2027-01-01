import type { LauncherErrorCode } from "@devspace/contracts";

export class LauncherError extends Error {
  code: LauncherErrorCode;
  status: number;

  constructor(code: LauncherErrorCode, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
