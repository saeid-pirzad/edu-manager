"use strict";

// Serialized into the isolated audit browser. Completion is observable in the
// file input's reset (the UI handler's finally), not a guessed storage duration.
module.exports = async function inspectBankFileRestore({
  name = "Classyar-QuestionBank (2).json",
  content,
  accept = false,
  writeDelayMs = 0,
}) {
  const repository = EduQuestionBankRepository,
    before = await repository.read(),
    panel = document.querySelector("#backupBankPanel .qb-backup"),
    input = panel?.querySelector('input[type="file"]'),
    originalSave = repository.save,
    counts = (bank) =>
      Object.fromEntries(
        ["courses", "units", "questions", "exams"].map((key) => [
          key,
          bank[key]?.length || 0,
        ]),
      ),
    message = () => panel.querySelector(".qb-backup-message"),
    confirmation = () => panel.querySelector(".qb-backup-confirm");
  if (!input || input.value || confirmation())
    throw Error("Restore file input is not ready for a new selection");
  const observed = { name, before: counts(before), delayedWrites: 0 };
  const wait = async (phase, ready) => {
    const deadline = performance.now() + 10_000;
    while (!ready()) {
      if (!input.isConnected || performance.now() >= deadline)
        throw Error(
          "Bank restore did not reach " +
            phase +
            ": " +
            JSON.stringify({
              ...observed,
              connected: input.isConnected,
              selected: Boolean(input.value),
              preview: Boolean(confirmation()),
              busy: panel.getAttribute("aria-busy"),
              message: message()?.textContent,
            }),
        );
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };
  try {
    // Exercise a write slower than the former 80ms assertion on every run.
    if (writeDelayMs)
      repository.save = async (...args) => {
        observed.delayedWrites++;
        await new Promise((resolve) => setTimeout(resolve, writeDelayMs));
        return originalSave(...args);
      };
    content ??= JSON.stringify(EduQuestionBank.empty());
    const transfer = new DataTransfer();
    transfer.items.add(new File([content], name, { type: "application/json" }));
    input.files = transfer.files;
    if (!input.value || input.files.length !== 1)
      throw Error("The backup File was not selected");
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await wait("preview or rejection", () => confirmation() || !input.value);
    observed.preview = Boolean(confirmation());
    observed.previewText = confirmation()?.textContent || "";
    observed.unchangedBeforeConfirmation =
      JSON.stringify(await repository.read()) === JSON.stringify(before);
    if (accept) {
      if (!confirmation())
        throw Error("Missing restore preview: " + message()?.textContent);
      const confirm = [...confirmation().querySelectorAll("button")].find(
        (button) => button.textContent === "تأیید",
      );
      if (!confirm || confirm.disabled)
        throw Error("Restore confirmation is not available");
      confirm.click();
    } else if (confirmation()) {
      // An unexpected preview is a failed rejection, never consent to restore.
      [...confirmation().querySelectorAll("button")]
        .find((button) => button.textContent === "انصراف")
        ?.click();
    }
    await wait(
      "selection completion",
      () =>
        !input.value &&
        !confirmation() &&
        panel.getAttribute("aria-busy") !== "true",
    );
    const after = await repository.read();
    observed.after = counts(after);
    observed.unchanged = JSON.stringify(after) === JSON.stringify(before);
    observed.revisionAdvanced = after.revision === before.revision + 1;
    observed.message = message()?.textContent;
    observed.error = !message()?.hidden && message()?.dataset.state === "error";
    observed.success =
      !message()?.hidden && message()?.dataset.state === "success";
    if (accept)
      observed.matchesReplacement =
        JSON.stringify({ ...after, revision: 0 }) ===
        JSON.stringify({ ...EduQuestionBank.parse(content), revision: 0 });
    return observed;
  } finally {
    repository.save = originalSave;
  }
};
