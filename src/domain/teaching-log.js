// Private, session-scoped teaching evidence. No attendance, grades or storage.
(function (root) {
  "use strict";
  const limits = Object.freeze({ topics: 100, title: 500, note: 10000 });
  function fail(message = "برنامه و یادداشت تدریس جلسه معتبر نیست.") {
    throw Object.assign(Error(message), { code: "TEACHING_LOG_INVALID" });
  }
  function record(value, fields) {
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      Reflect.ownKeys(value).length !== fields.length ||
      !fields.every((field) => {
        const descriptor = Object.getOwnPropertyDescriptor(value, field);
        return (
          descriptor &&
          descriptor.enumerable &&
          Object.hasOwn(descriptor, "value")
        );
      })
    )
      fail();
  }
  function text(value, maximum, required = false) {
    if (typeof value !== "string" || (required && !value.trim())) fail();
    for (let index = 0, length = 0; index < value.length; length++) {
      if (length >= maximum) fail();
      index += value.codePointAt(index) > 0xffff ? 2 : 1;
    }
  }
  function validate(log) {
    if (log === undefined) return true;
    record(log, ["topics", "note"]);
    text(log.note, limits.note);
    if (
      !Array.isArray(log.topics) ||
      log.topics.length > limits.topics ||
      Reflect.ownKeys(log.topics).length !== log.topics.length + 1
    )
      fail();
    const ids = new Set();
    for (let index = 0; index < log.topics.length; index++) {
      const descriptor = Object.getOwnPropertyDescriptor(
        log.topics,
        String(index),
      );
      if (
        !descriptor ||
        !descriptor.enumerable ||
        !Object.hasOwn(descriptor, "value")
      )
        fail();
      const topic = descriptor.value;
      record(topic, ["id", "title", "done"]);
      if (
        !isSafeRecordId(topic.id) ||
        ids.has(topic.id) ||
        typeof topic.done !== "boolean"
      )
        fail();
      text(topic.title, limits.title, true);
      ids.add(topic.id);
    }
    return true;
  }
  function copy(log) {
    validate(log);
    return log === undefined
      ? { topics: [], note: "" }
      : {
          topics: log.topics.map((topic) => ({
            id: topic.id,
            title: topic.title,
            done: topic.done,
          })),
          note: log.note,
        };
  }
  function read(session) {
    if (!session || typeof session !== "object" || Array.isArray(session))
      fail();
    return copy(
      Object.hasOwn(session, "teachingLog") ? session.teachingLog : undefined,
    );
  }
  function hasContent(log) {
    validate(log);
    return !!log && (log.topics.length > 0 || log.note.length > 0);
  }
  function reduce(log, action) {
    const next = copy(log);
    if (!action || typeof action !== "object" || Array.isArray(action)) fail();
    const fields = {
      add: ["type", "id", "title"],
      rename: ["type", "id", "title"],
      done: ["type", "id", "done"],
      remove: ["type", "id"],
      note: ["type", "value"],
    };
    if (!Object.hasOwn(fields, action.type)) fail();
    record(action, fields[action.type]);
    if (action.type === "note") {
      text(action.value, limits.note);
      next.note = action.value;
    } else {
      if (!isSafeRecordId(action.id)) fail();
      const index = next.topics.findIndex((topic) => topic.id === action.id);
      if (action.type === "add") {
        if (index >= 0 || next.topics.length >= limits.topics) fail();
        text(action.title, limits.title, true);
        next.topics.push({ id: action.id, title: action.title, done: false });
      } else {
        if (index < 0) fail("موضوع انتخاب‌شده دیگر در این جلسه وجود ندارد.");
        if (action.type === "rename") {
          text(action.title, limits.title, true);
          next.topics[index].title = action.title;
        } else if (action.type === "done") {
          if (typeof action.done !== "boolean") fail();
          next.topics[index].done = action.done;
        } else next.topics.splice(index, 1);
      }
    }
    validate(next);
    return next;
  }
  root.EduTeachingLog = Object.freeze({
    limits,
    validate,
    read,
    hasContent,
    reduce,
  });
})(globalThis);
