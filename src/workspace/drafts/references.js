let gradeDraftNotice = null;

function gradeDraftLocation(item) {
  const { school, classObj: classroom } = findClassById(item.classId) || {},
    lesson = getLessonObj(classroom, item.lid),
    student = getStudentObj(classroom, item.sid),
    pod = lesson?.poudmans?.find(({ id }) => id === item.pid),
    unit = pod?.units.find(({ id }) => id === item.uid),
    annualField = globalThis.EduAcademicYearModel?.gradeField(item.field),
    term = item.assessmentTerm || workspace?.termKind,
    stage = annualField
      ? "ارزشیابی " + Number(annualField.slot.slice(-1)).toLocaleString("fa-IR")
      : item.kind === "k"
        ? (item.field.startsWith("midterm") ? "میان‌ترم" : "پایان‌ترم") +
          (term ? " نوبت " + (term === "second" ? "دوم" : "اول") : "")
        : "";
  return [
    student?.name || "هنرجوی نامشخص",
    school?.name,
    classroom?.name || "کلاس نامشخص",
    lesson?.name || "درس نامشخص",
    stage,
    pod?.name,
    unit?.name,
    gradeFieldLabel(lesson || {}, item.field),
  ]
    .filter(Boolean)
    .join(" · ");
}

function gradeDraftReferenceKey(item) {
  return JSON.stringify([item.assessmentPeriodId || "", inputKey(item)]);
}

function gradeDraftReferenceDetails(locations) {
  const first = locations[0],
    others = locations.length - 1;
  return first
    ? first.label +
        (others ? " و " + others.toLocaleString("fa-IR") + " مورد دیگر" : "")
    : "";
}

function gradeDraftReferenceMessage(message, locations) {
  const details = gradeDraftReferenceDetails(locations);
  return details ? message + "\n" + details : message;
}

function paintGradeDraftReferenceCopy(element, message, locations) {
  let title = element.querySelector(".grade-draft-reference-title");
  let details = element.querySelector(".grade-draft-reference-details");
  if (!title || !details) {
    title = document.createElement("span");
    title.className = "grade-draft-reference-title";
    details = document.createElement("span");
    details.className = "grade-draft-reference-details";
    element.replaceChildren(title, "\n", details);
  }
  const reference = gradeDraftReferenceDetails(locations);
  if (title.textContent !== message) title.textContent = message;
  if (details.textContent !== reference) details.textContent = reference;
}

function rememberGradeDraftReferences(
  items,
  message,
  { recovered = false } = {},
) {
  if (db.settings.password && !isAuthenticated) return message;
  const modalEditor = recovered
    ? null
    : document.querySelector(
        "#modal:not(.hidden) #modalBody > :not([data-grade-draft-reference-modal])",
      );
  const locations = items.map((item) => ({
    item,
    key: gradeDraftReferenceKey(item),
    label: gradeDraftLocation(item),
  }));
  if (!locations.length) return message;
  gradeDraftNotice = {
    workspaceId: workspace.id,
    installation: installationToken,
    locations,
    recovered,
    modalEditor,
    message,
  };
  return gradeDraftReferenceMessage(message, locations);
}

function visibleGradeDraftLocations() {
  if (
    !gradeDraftNotice ||
    gradeDraftNotice.workspaceId !== workspace?.id ||
    gradeDraftNotice.installation !== installationToken ||
    !ready ||
    fileMode ||
    blocked ||
    resetBusy ||
    connectionRetired ||
    periodLoading ||
    (db.settings.password && !isAuthenticated)
  )
    return [];
  return gradeDraftNotice.locations.filter(({ item }) => {
    return item.assessmentPeriodId
      ? assessmentContext.hasDraftReference(item)
      : gradeDraftNotice.recovered || drafts.has(inputKey(item));
  });
}

function paintGradeDraftReference() {
  const locations = visibleGradeDraftLocations();
  let button = document.getElementById("gradeDraftReference");
  const label = gradeDraftNotice?.recovered
    ? locations.length === 1
      ? "نمرهٔ بازیابی‌شده"
      : "نمرات بازیابی‌شده"
    : locations.length === 1
      ? "رفتن به نمره"
      : "یافتن نمره‌ها";
  if (!locations.length) button?.remove();
  else {
    if (!button) {
      const panel = document.querySelector("#app .workspace-bar");
      if (panel) {
        button = document.createElement("button");
        button.id = "gradeDraftReference";
        button.type = "button";
        button.className = "ghost";
        button.dataset.uiTone = "grade-reference";
        button.dataset.workspaceAction = "locate-grade-drafts";
        panel.append(button);
      }
    }
    if (button) {
      if (button.textContent !== label) button.textContent = label;
      button.title = locations.length === 1 ? locations[0].label : label;
    }
  }
  const statusElement = document.getElementById("saveStatus");
  const showingReference =
    !!locations.length &&
    !!statusElement &&
    !statusElement.hidden &&
    statusElement.textContent ===
      gradeDraftReferenceMessage(
        gradeDraftNotice.message,
        gradeDraftNotice.locations,
      );
  statusElement?.classList.toggle(
    "grade-draft-reference-copy",
    showingReference,
  );
  if (showingReference)
    paintGradeDraftReferenceCopy(
      statusElement,
      gradeDraftNotice.message,
      gradeDraftNotice.locations,
    );

  const editor = gradeDraftNotice?.modalEditor;
  const body = editor?.closest("#modal:not(.hidden) #modalBody");
  const existing = document.querySelector("[data-grade-draft-reference-modal]");
  if (!body || !locations.length) {
    existing?.remove();
    return;
  }
  const notice = existing || document.createElement("div");
  notice.dataset.gradeDraftReferenceModal = "";
  notice.className = "grade-draft-reference-modal no-print";
  if (!existing) {
    const text = document.createElement("span");
    text.className = "grade-draft-reference-copy";
    text.setAttribute("role", "alert");
    const action = document.createElement("button");
    action.type = "button";
    action.className = "ghost";
    action.dataset.uiTone = "grade-reference";
    action.dataset.workspaceAction = "locate-grade-drafts";
    notice.append(text, action);
    editor.before(notice);
  }
  const text = notice.querySelector(".grade-draft-reference-copy");
  const action = notice.querySelector("button");
  paintGradeDraftReferenceCopy(text, gradeDraftNotice.message, locations);
  if (action.textContent !== label) action.textContent = label;
}

async function locateGradeDrafts(key) {
  const locations = visibleGradeDraftLocations();
  if (!locations.length) return;
  const location = key
    ? locations.find((entry) => entry.key === key)
    : locations.length === 1
      ? locations[0]
      : null;
  if (key && !location) throw Error("این نشانی دیگر در فهرست نمره‌ها نیست.");
  if (location) {
    const origin = gradeDraftNotice;
    const opened = await openGradeDraftField(location.item);
    if (opened && gradeDraftNotice === origin && origin.recovered) {
      origin.locations = origin.locations.filter((entry) => entry !== location);
      if (!origin.locations.length) gradeDraftNotice = null;
    }
    paintGradeDraftReference();
    return;
  }
  showModal(
    gradeDraftNotice.recovered ? "نمرات بازیابی‌شده" : "نمرات نیازمند اصلاح",
    '<div class="draft-review"><div class="table-scroll draft-review-table"><table><thead><tr><th>هنرجو، کلاس، درس و بخش نمره</th><th>مشاهدهٔ فیلد</th></tr></thead><tbody>' +
      locations
        .map(
          (entry) =>
            "<tr><td>" +
            esc(entry.label) +
            '</td><td><button type="button" class="ghost" data-workspace-action="open-grade-draft" data-key="' +
            esc(entry.key) +
            '">رفتن به نمره</button></td></tr>',
        )
        .join("") +
      "</tbody></table></div></div>",
  );
}
