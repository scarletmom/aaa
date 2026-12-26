const { usageOf } = require("./usage");

const FEATURE = "Photo Search";

// A fixed id, so the website's server finds this workflow on every database and a rename never breaks it.
const STEP = { id: "photo-search", name: "Photo Search · Find videos" };
const RESULT_FIELDS = ["id", "type", "url", "thumbnail", "title", "similarity"];

const lockReason = (id) => (id === STEP.id ? FEATURE : null);

// Must stay callable by id, so Pipeline can't be unticked.
function saveProblem(id, input) {
  if (id !== STEP.id) return null;
  return usageOf(input).includes("pipeline") ? null : `This workflow is used by ${FEATURE}, so Pipeline must stay ticked under Use for.`;
}

const definition = () => ({
  nodes: [
    {
      id: "in",
      type: "input",
      name: "Input",
      position: [80, 200],
      params: {
        fields: [
          { key: "image", value: "", required: true, kind: "image" },
          { key: "imageSmall", value: "", required: true, kind: "image" },
        ],
        urlField: "",
        matchType: "none",
        matchValue: "",
        cacheSeconds: 0,
        onError: "error",
        testInput: JSON.stringify({ image: "https://example.com/photo-1000.jpg", imageSmall: "https://example.com/photo-300.jpg" }, null, 2),
      },
    },
    {
      id: "out",
      type: "respond",
      name: "Output",
      position: [640, 200],
      params: { mode: "json", items: "all", fields: RESULT_FIELDS.map((key) => ({ key, value: `{{ $json.${key} }}` })), status: 0 },
    },
  ],
  connections: [{ from: "in", to: "out" }],
});

// Creates the workflow if it's missing and never touches an existing one, so it's safe to run again.
async function ensurePhotoSearchWorkflow(store) {
  if (store.get(STEP.id)) return { created: [], existing: [STEP.name] };
  await store.save({ name: STEP.name, active: false, usage: ["pipeline"], ...definition() }, STEP.id);
  return { created: [STEP.name], existing: [] };
}

module.exports = { FEATURE, STEP, lockReason, saveProblem, ensurePhotoSearchWorkflow };
