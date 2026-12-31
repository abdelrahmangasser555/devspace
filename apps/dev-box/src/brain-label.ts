export function brainFolderLabel(userName: string, userEmail: string): string {
  const fromName = userName
    .trim()
    .split(/\s+/)[0]
    ?.toLowerCase()
    .replace(/[^a-z0-9._-]/g, "");
  if (fromName && fromName.length >= 2) return fromName;
  const fromEmail = userEmail
    .split("@")[0]
    ?.toLowerCase()
    .replace(/[^a-z0-9._-]/g, "");
  return fromEmail && fromEmail.length >= 2 ? fromEmail : "personal";
}
