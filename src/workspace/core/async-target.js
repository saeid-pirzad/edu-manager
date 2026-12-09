// Read-only UI operations may wait for their own writes to finish, so revision
// changes are allowed. Switching workspace or selected class is not.
function preserveAsyncTarget({ classScoped = false } = {}) {
  assertWorkspaceReadable();
  const id = workspace.id,
    database = connection,
    installation =
      typeof installationToken === "undefined" ? null : installationToken,
    schoolId = state.schoolId,
    classId = state.classId;
  return () => {
    assertWorkspaceReadable();
    if (
      typeof installationToken !== "undefined" &&
      installationToken !== installation
    )
      throw Object.assign(
        Error("اطلاعات نصب برنامه تغییر کرده است؛ عملیات را دوباره باز کنید."),
        { code: "INSTALLATION_CHANGED" },
      );
    if (
      workspace.id !== id ||
      connection !== database ||
      (classScoped &&
        (state.schoolId !== schoolId || state.classId !== classId))
    )
      throw Error(
        "سال تحصیلی یا کلاس هنگام آماده‌سازی تغییر کرد؛ عملیات را دوباره باز کنید.",
      );
  };
}
