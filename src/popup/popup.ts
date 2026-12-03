import {initializePageTheme} from "../theme";
import browser from "webextension-polyfill";
import type {ExportFormat} from "../export";
import {
  clearTranslationRecords,
  deleteTranslationRecord,
  downloadTranslationRecords,
  formatLabel,
  formatRecordDate,
  getTranslationRecords,
  pluralizeRecords,
  recordHostname,
  restoreTranslationRecord
} from "../history";
import {errorMessage, type TranslationRecord} from "../types";
import {uniqueTranslationForms} from "../translation-variants";
import {loadInterfaceLanguage, observeLocalizedDom, setActiveLanguage, translate, type InterfaceLanguage} from "../i18n";
import {getExtensionSettings, ONBOARDING_COMPLETED_KEY} from "../settings";

initializePageTheme();

const extensionApi = browser;
const listElement = document.querySelector<HTMLOListElement>("#records")!;
const emptyElement = document.querySelector<HTMLElement>("#empty")!;
const counterElement = document.querySelector<HTMLElement>("#counter")!;
const clearButton = document.querySelector<HTMLButtonElement>("#clear")!;
const settingsButton = document.querySelector<HTMLButtonElement>("#settings")!;
const historyButton = document.querySelector<HTMLButtonElement>("#history")!;
const exportButton = document.querySelector<HTMLButtonElement>("#export")!;
const copyAllButton = document.querySelector<HTMLButtonElement>("#copy-all")!;
const formatSelect = document.querySelector<HTMLSelectElement>("#export-format")!;
let records: TranslationRecord[] = [];
let activeInterfaceLanguage: InterfaceLanguage = "ru";
let recordContentSequence = 0;
const COLLAPSIBLE_TEXT_LENGTH = 300;
const copyAllIcon = createCopyIcon();
let copyAllFeedbackTimer: ReturnType<typeof setTimeout> | undefined;
copyAllButton.prepend(copyAllIcon);

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => void initialize(), {once: true});
else void initialize();
clearButton.addEventListener("click", clearRecords);
settingsButton.addEventListener("click", () => void openSettings());
historyButton.addEventListener("click", () => void openHistory());
exportButton.addEventListener("click", () => void exportRecords());
copyAllButton.addEventListener("click", () => void copyAllRecords());
formatSelect.addEventListener("change", updateExportButton);

async function initialize() {
  let language: InterfaceLanguage = "ru";
  try {
    const onboarding = await extensionApi.storage.local.get(ONBOARDING_COMPLETED_KEY);
    if (onboarding[ONBOARDING_COMPLETED_KEY] === false) {
      await extensionApi.tabs.create({url: extensionApi.runtime.getURL("options/index.html#welcome")});
      window.close();
      return;
    }
    language = (await getExtensionSettings()).interfaceLanguage;
  } catch (_error) {
    // Keep Russian defaults when settings cannot be read.
  }
  await loadInterfaceLanguage(language);
  activeInterfaceLanguage = language;
  setActiveLanguage(language);
  observeLocalizedDom(document, language);
  updateExportButton();
  await loadRecords();
}

async function openHistory() {
  await extensionApi.tabs.create({url: extensionApi.runtime.getURL("options/index.html#history")});
  window.close();
}

async function openSettings() {
  await extensionApi.tabs.create({url: extensionApi.runtime.getURL("options/index.html#settings")});
  window.close();
}

async function loadRecords() {
  try {
    records = await getTranslationRecords();
    render();
  } catch (error) {
    records = [];
    render();
    showNotice(errorMessage(error, "Ошибка загрузки"));
  }
}

function render() {
  listElement.replaceChildren(...records.map(createRecordElement));
  emptyElement.hidden = records.length > 0;
  counterElement.textContent = pluralizeRecords(records.length);
  clearButton.disabled = records.length === 0;
  exportButton.disabled = records.length === 0;
  copyAllButton.disabled = records.length === 0;
  formatSelect.disabled = records.length === 0;
}

function createRecordElement(record: TranslationRecord) {
  const item = document.createElement("li");
  item.className = "record";

  const pair = document.createElement("div");
  pair.className = "pair";
  const termLine = document.createElement("div");
  termLine.className = "term-line";
  termLine.append(textElement("span", "original", record.text));
  if (record.transcription) termLine.append(textElement("span", "record-transcription", record.transcription));
  pair.append(termLine, textElement("span", "translated", record.translation));
  const alternatives = uniqueTranslationForms([record.translation, ...record.translations]).slice(1);
  if (alternatives.length) {
    pair.append(textElement("span", "translation-alternatives", alternatives.join(", ")));
  }
  const sentence = textElement("div", "sentence", record.sentence);
  const meta = document.createElement("div");
  meta.className = "meta";
  meta.append(textElement("time", "", formatRecordDate(record.createdAt)));

  if (record.pageUrl) {
    const link = document.createElement("a");
    link.className = "source-link";
    link.href = record.pageUrl;
    link.target = "_blank";
    link.rel = "noreferrer";
    link.textContent = record.pageTitle || recordHostname(record.pageUrl);
    link.title = record.pageUrl;
    meta.append(link);
  }

  const copyButton = document.createElement("button");
  copyButton.className = "copy-record";
  copyButton.type = "button";
  const copyIcon = createCopyIcon();
  copyButton.append(copyIcon);
  copyButton.title = translate("Копировать всё", activeInterfaceLanguage);
  copyButton.setAttribute("aria-label", copyButton.title);
  copyButton.addEventListener("click", async () => {
    const value = recordClipboardText(record);
    try {
      await navigator.clipboard.writeText(value);
      copyButton.textContent = "✓";
      setTimeout(() => { if (copyButton.isConnected) copyButton.replaceChildren(copyIcon); }, 1200);
    } catch (error) {
      showNotice(errorMessage(error, "Не удалось скопировать переводы"));
    }
  });

  const deleteButton = document.createElement("button");
  deleteButton.className = "delete-record";
  deleteButton.type = "button";
  deleteButton.append(createTrashIcon());
  deleteButton.title = "Удалить запись";
  deleteButton.setAttribute("aria-label", `Удалить перевод «${record.text}»`);
  deleteButton.addEventListener("click", () => void deleteRecord(record, deleteButton));
  const actions = document.createElement("div");
  actions.className = "record-actions";
  actions.append(copyButton, deleteButton);
  meta.append(actions);

  const content = document.createElement("div");
  content.className = "record-content";
  content.id = `popup-record-content-${++recordContentSequence}`;
  content.append(pair, sentence);
  item.append(content);
  if (record.text.length > COLLAPSIBLE_TEXT_LENGTH) {
    item.classList.add("collapsed");
    const toggle = document.createElement("button");
    toggle.className = "toggle-record";
    toggle.type = "button";
    toggle.setAttribute("aria-controls", content.id);
    toggle.setAttribute("aria-expanded", "false");
    toggle.innerHTML = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4.5 3 3 3-3"/></svg><span></span>';
    const label = toggle.querySelector("span")!;
    label.textContent = translate("Развернуть", activeInterfaceLanguage);
    toggle.addEventListener("click", () => {
      const collapsed = item.classList.toggle("collapsed");
      toggle.setAttribute("aria-expanded", String(!collapsed));
      label.textContent = translate(collapsed ? "Развернуть" : "Свернуть", activeInterfaceLanguage);
    });
    item.append(toggle);
  }
  item.append(meta);
  return item;
}

function recordClipboardText(record: TranslationRecord) {
  return [record.text, ...uniqueTranslationForms([record.translation, ...(record.translations || [])])].join("\n");
}

async function copyAllRecords() {
  if (!records.length) return;
  const value = records.map(recordClipboardText).join("\n\n");
  copyAllButton.disabled = true;
  try {
    await navigator.clipboard.writeText(value);
    clearTimeout(copyAllFeedbackTimer);
    const check = document.createElementNS("http://www.w3.org/2000/svg", "path");
    check.setAttribute("d", "m5 12 4 4L19 6");
    copyAllIcon.replaceChildren(check);
    copyAllFeedbackTimer = setTimeout(() => {
      copyAllIcon.replaceChildren(...createCopyIcon().children);
    }, 1200);
  } catch (error) {
    showNotice(errorMessage(error, "Не удалось скопировать переводы"));
  } finally {
    copyAllButton.disabled = records.length === 0;
  }
}

async function deleteRecord(record: TranslationRecord, button: HTMLButtonElement) {
  const recordIndex = records.indexOf(record);
  button.disabled = true;
  try {
    await deleteTranslationRecord(record);
    records = records.filter((item) => item !== record);
    render();
    showUndoNotice(record, recordIndex);
  } catch (error) {
    button.disabled = false;
    showNotice(errorMessage(error, "Ошибка удаления"));
  }
}

function showUndoNotice(record: TranslationRecord, recordIndex: number) {
  const notice = document.querySelector<HTMLElement>("#notice")!;
  const message = document.createElement("span");
  message.textContent = "Запись удалена";
  const undoButton = document.createElement("button");
  undoButton.className = "undo-button";
  undoButton.type = "button";
  undoButton.textContent = "Отменить";
  undoButton.addEventListener("click", async () => {
    undoButton.disabled = true;
    try {
      await restoreTranslationRecord(record, recordIndex);
      const index = Math.max(0, Math.min(recordIndex, records.length));
      records.splice(index, 0, record);
      render();
      showNotice("Запись восстановлена");
    } catch (error) {
      undoButton.disabled = false;
      showNotice(errorMessage(error, "Ошибка восстановления"));
    }
  });
  notice.replaceChildren(message, undoButton);
  notice.classList.add("visible");
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => notice.classList.remove("visible"), 6000);
}

function createTrashIcon() {
  const namespace = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(namespace, "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  const paths = [
    "M3 6h18",
    "M8 6V4h8v2",
    "M19 6l-1 14H6L5 6",
    "M10 11v5",
    "M14 11v5"
  ];
  paths.forEach((data) => {
    const path = document.createElementNS(namespace, "path");
    path.setAttribute("d", data);
    icon.append(path);
  });
  return icon;
}

function createCopyIcon() {
  const namespace = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(namespace, "svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  const back = document.createElementNS(namespace, "path");
  back.setAttribute("d", "M7 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v2");
  const front = document.createElementNS(namespace, "rect");
  front.setAttribute("x", "9");
  front.setAttribute("y", "9");
  front.setAttribute("width", "12");
  front.setAttribute("height", "12");
  front.setAttribute("rx", "2");
  icon.append(back, front);
  return icon;
}

async function clearRecords() {
  if (!records.length || !confirm(translate("Удалить все сохранённые переводы?"))) return;
  try {
    await clearTranslationRecords();
    records = [];
    render();
    showNotice("Список очищен");
  } catch (error) {
    showNotice(errorMessage(error, "Ошибка очистки"));
  }
}

async function exportRecords() {
  if (!records.length) return;
  const format = formatSelect.value as ExportFormat;
  exportButton.disabled = true;
  formatSelect.disabled = true;
  try {
    await downloadTranslationRecords(records, format);
    showNotice(`Файл ${formatLabel(format)} подготовлен`);
  } catch (error) {
    showNotice(errorMessage(error, "Не удалось подготовить файл"));
  } finally {
    exportButton.disabled = false;
    formatSelect.disabled = false;
  }
}

function textElement<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text: string) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text || "—";
  return element;
}

function updateExportButton() {
  exportButton.textContent = translate(`Скачать ${formatLabel(formatSelect.value as ExportFormat)}`);
}

let noticeTimer: ReturnType<typeof setTimeout> | undefined;
function showNotice(message: string) {
  const notice = document.querySelector<HTMLElement>("#notice")!;
  notice.replaceChildren(document.createTextNode(message));
  notice.classList.add("visible");
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => notice.classList.remove("visible"), 2200);
}
