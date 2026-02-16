<template>
  <main class="layout">
    <section class="panel control-panel">
      <header class="panel-head">
        <p class="eyebrow">GTOpen Desktop Bridge</p>
        <h1>Vue UI driving Allegro SKILL via Electron</h1>
      </header>

      <div class="field">
        <label for="allegroExe">Allegro executable</label>
        <div class="row">
          <input
            id="allegroExe"
            v-model="form.allegroExe"
            type="text"
            placeholder="C:\\Cadence\\SPB_17.4\\tools\\bin\\allegro.exe"
          />
          <button type="button" @click="pickExecutable">Browse</button>
        </div>
      </div>

      <div class="field">
        <label for="workDir">Design working directory</label>
        <div class="row">
          <input
            id="workDir"
            v-model="form.designWorkingDir"
            type="text"
            placeholder="E:\\PCB_Project\\board"
          />
          <button type="button" @click="pickFolder">Browse</button>
        </div>
      </div>

      <div class="actions">
        <button type="button" class="ghost" :disabled="busy" @click="saveSettings">
          Save Settings
        </button>
        <button type="button" class="ghost" :disabled="busy" @click="runDiagnose">
          Environment Check
        </button>
        <button type="button" :disabled="busy" @click="runInstall">
          Install GTOpen
        </button>
        <button type="button" :disabled="busy" @click="runLoad">
          Load GTOpen
        </button>
      </div>

      <div class="field">
        <label for="skillCmd">Skill command</label>
        <div class="row">
          <input
            id="skillCmd"
            v-model="skillCommand"
            type="text"
            placeholder="gt_calculator_main"
          />
          <button type="button" :disabled="busy" @click="runSkillCommand">Run</button>
        </div>
      </div>

      <p class="status">{{ status }}</p>
      <p v-if="lastError" class="status error">
        {{ lastError.code }}: {{ lastError.message }}
      </p>

      <div v-if="diagnostics.length" class="diag">
        <p class="diag-title">Diagnostics</p>
        <ul class="diag-list">
          <li v-for="item in diagnostics" :key="item.key" :class="item.ok ? 'ok' : 'bad'">
            [{{ item.ok ? "OK" : "FAIL" }}] {{ item.key }} - {{ item.message }}
          </li>
        </ul>
      </div>

      <p class="hint">
        Browser sandbox cannot call Allegro directly. The call happens in Electron main process via
        local child process.
      </p>
    </section>

    <section class="panel log-panel">
      <header class="panel-head">
        <p class="eyebrow">Runtime</p>
        <h2>Allegro process log</h2>
      </header>
      <pre>{{ logs.join("\n") }}</pre>
    </section>
  </main>
</template>

<script setup>
import { onBeforeUnmount, onMounted, reactive, ref } from "vue";

const form = reactive({
  allegroExe: "",
  designWorkingDir: ""
});
const status = ref("Ready");
const busy = ref(false);
const logs = ref([]);
const skillCommand = ref("gt_calculator_main");
const diagnostics = ref([]);
const lastError = ref(null);

let disposeLogListener = null;

function appendLog(line) {
  const stamp = new Date().toLocaleTimeString();
  logs.value.push(`${stamp}  ${line}`);
  if (logs.value.length > 500) {
    logs.value.shift();
  }
}

async function loadSettings() {
  const settings = await window.gtopenApi.getSettings();
  form.allegroExe = settings.allegroExe || "";
  form.designWorkingDir = settings.designWorkingDir || "";
}

async function saveSettings({ silent = false } = {}) {
  await window.gtopenApi.saveSettings({
    allegroExe: form.allegroExe.trim(),
    designWorkingDir: form.designWorkingDir.trim()
  });
  if (!silent) {
    status.value = "Settings saved.";
  }
}

async function pickExecutable() {
  const selected = await window.gtopenApi.pickExecutable();
  if (selected) {
    form.allegroExe = selected;
  }
}

async function pickFolder() {
  const selected = await window.gtopenApi.pickFolder();
  if (selected) {
    form.designWorkingDir = selected;
  }
}

async function runAction(label, fn) {
  busy.value = true;
  status.value = `${label} running...`;
  lastError.value = null;
  try {
    await saveSettings({ silent: true });
    await fn();
    status.value = `${label} finished.`;
  } catch (error) {
    const meta = error && error.meta ? error.meta : null;
    const resolved = {
      code: meta && meta.code ? meta.code : "UNHANDLED_ERROR",
      message: meta && meta.message ? meta.message : error.message || "Unknown error",
      detail: meta && meta.detail ? meta.detail : ""
    };
    lastError.value = resolved;
    status.value = `${label} failed: ${resolved.message}`;
    appendLog(`[error][${resolved.code}] ${resolved.message}`);
    if (resolved.detail) {
      appendLog(`[error-detail] ${resolved.detail}`);
    }
  } finally {
    busy.value = false;
  }
}

async function runDiagnose() {
  busy.value = true;
  status.value = "Environment check running...";
  lastError.value = null;
  try {
    await saveSettings({ silent: true });
    const result = await window.gtopenApi.diagnose();
    diagnostics.value = result.checks || [];
    if (result.ok) {
      status.value = "Environment check passed.";
      appendLog("[diagnose] All checks passed.");
    } else {
      status.value = "Environment check found issues.";
      for (const item of diagnostics.value.filter((x) => !x.ok)) {
        appendLog(`[diagnose-fail] ${item.key}: ${item.message}`);
      }
    }
  } catch (error) {
    const meta = error && error.meta ? error.meta : null;
    const resolved = {
      code: meta && meta.code ? meta.code : "DIAGNOSE_ERROR",
      message: meta && meta.message ? meta.message : error.message || "Unknown error",
      detail: meta && meta.detail ? meta.detail : ""
    };
    lastError.value = resolved;
    status.value = `Environment check failed: ${resolved.message}`;
    appendLog(`[error][${resolved.code}] ${resolved.message}`);
    if (resolved.detail) {
      appendLog(`[error-detail] ${resolved.detail}`);
    }
  } finally {
    busy.value = false;
  }
}

function runInstall() {
  return runAction("Install", () => window.gtopenApi.runInstall());
}

function runLoad() {
  return runAction("Load", () => window.gtopenApi.runLoad());
}

function runSkillCommand() {
  const command = skillCommand.value.trim();
  if (!command) {
    status.value = "Skill command is empty.";
    return;
  }
  return runAction("Run skill", () => window.gtopenApi.runSkill(command));
}

onMounted(async () => {
  disposeLogListener = window.gtopenApi.onLog((line) => appendLog(line));
  await loadSettings();
  await runDiagnose();
});

onBeforeUnmount(() => {
  if (disposeLogListener) {
    disposeLogListener();
  }
});
</script>
