/*
 * Ödev Takip
 * Telif Hakkı (C) 2026 xevrado
 * Bu dosya GNU Affero General Public License v3.0 (AGPL-3.0-only) ile lisanslanmıştır.
 */

import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app-check.js";
import {
  getAuth,
  GoogleAuthProvider,
  linkWithCredential,
  onAuthStateChanged,
  reload,
  signInAnonymously,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getFirestore,
  limit,
  onSnapshot,
  query,
  orderBy,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

(function () {
  "use strict";

  const grades = Array.from({ length: 8 }, (_, index) => String(index + 5));
  const sections = "ABCDEF".split("");
  const monthNames = [
    "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
    "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"
  ];
  const weekdays = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
  const feedbackCategoryLabels = {
    bug: "Hata",
    idea: "Öneri",
    usability: "Kullanım deneyimi",
    other: "Diğer"
  };

  // Birbirinden ayırt edilebilen ders renk paletleri
  const subjectPalette = [
    { color: "#6b5ce7", bg: "#f0eeff", text: "#493ab8" },
    { color: "#2f80ed", bg: "#ebf3ff", text: "#1e5db5" },
    { color: "#0f969c", bg: "#e6f7f7", text: "#096a6e" },
    { color: "#2a9d6f", bg: "#e9f7f0", text: "#1d6f4e" },
    { color: "#c97b1e", bg: "#fff4e6", text: "#8f5411" },
    { color: "#d44d7e", bg: "#ffeff5", text: "#9c2d56" },
    { color: "#8c54d0", bg: "#f5eeff", text: "#6232a0" },
    { color: "#3d6098", bg: "#edf2fa", text: "#28436e" }
  ];

  const firebaseConfig = {
    apiKey: "AIzaSyAqrW_WnSZ4XPTjBowFhZCAxzPJRkFtZm8",
    authDomain: "okul-odev-takip.firebaseapp.com",
    projectId: "okul-odev-takip",
    storageBucket: "okul-odev-takip.firebasestorage.app",
    messagingSenderId: "768033872150",
    appId: "1:768033872150:web:d39d23b38a9dcd87959837",
  };

  const firebaseApp = initializeApp(firebaseConfig);
  const appCheckSiteKey = "6Lc18k4uAAAAADNliuN3Cmm5e4RwAO_1Ve9jyB7C";
  let appCheckInitError = null;
  let feedbackAppCheckInitError = null;
  try {
    initializeAppCheck(firebaseApp, {
      provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey),
      isTokenAutoRefreshEnabled: true
    });
  } catch (error) {
    console.error("Firebase App Check başlatılamadı.", error);
    appCheckInitError = error;
  }
  const feedbackFirebaseApp = initializeApp(firebaseConfig, "anonymous-feedback");
  try {
    initializeAppCheck(feedbackFirebaseApp, {
      provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey),
      isTokenAutoRefreshEnabled: true
    });
  } catch (error) {
    console.error("Anonim geri bildirim App Check başlatılamadı.", error);
    feedbackAppCheckInitError = error;
  }
  const auth = getAuth(firebaseApp);
  const feedbackAuth = getAuth(feedbackFirebaseApp);
  const db = getFirestore(firebaseApp);
  const feedbackDb = getFirestore(feedbackFirebaseApp);
  const googleProvider = new GoogleAuthProvider();
  googleProvider.setCustomParameters({ prompt: "select_account" });

  // Uygulama durumu
  let today = startOfDay(new Date());

  let currentScreen = "welcome"; // welcome | classes | panel
  let panelView = "calendar"; // calendar | list

  let selectedGrade = "9";
  let selectedSection = "A";
  let shownMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  let selectedDate = new Date(today);
  let showPastHomework = false;
  let showAllOngoing = false;
  let highlightedHomeworkId = null;
  let pinnedHomeworkId = null;

  let homework = [];
  let homeworkUnsubscribe = null;
  let homeworkSubToken = 0;

  let currentUser = null;
  let userRole = null; // null | "editor" | "admin"
  let userAssignedGrade = null;
  let userAssignedSection = null;
  let editorRoleUnsubscribe = null;
  let editorRoleToken = 0;
  let authReady = false;
  let manualAuthFlow = false;
  let pendingGoogleLinkEmail = null;
  let pendingGoogleCredential = null;

  let editingHomeworkId = null;
  let homeworkFormInitial = null;
  let homeworkRequestToken = 0;
  let pendingAfterLogin = null; // "homework" | "admin" | null
  let lastTriggerEl = null;
  let feedbackStep = "compose"; // compose | confirm
  let feedbackSending = false;
  let feedbackRequestToken = 0;

  let adminTab = "editors"; // editors | invites | feedback
  let adminEditors = [];
  let adminInvites = [];
  let adminFeedback = [];
  let adminEditorsLoaded = false;
  let adminInvitesLoaded = false;
  let adminFeedbackLoaded = false;
  let adminEditorsLoadError = false;
  let adminInvitesLoadError = false;
  let adminFeedbackLoadError = false;
  let adminEditorsUnsub = null;
  let adminInvitesUnsub = null;
  let adminFeedbackUnsub = null;

  let toastTimer = null;
  let confirmResolve = null;
  let confirmBusy = false;
  let confirmTriggerEl = null;
  const serviceNotices = { appCheck: "", auth: "", route: "", homework: "" };

  // DOM yardımcıları
  const $ = (id) => document.getElementById(id);

  const welcomeScreen = $("welcome-screen");
  const classesScreen = $("classes-screen");
  const classPickerForm = $("class-picker-form");
  const classGradeSelect = $("class-grade-select");
  const classSectionSelect = $("class-section-select");
  const classPanelScreen = $("class-panel-screen");
  const navClassesBtn = $("nav-classes");
  const signInBtn = $("sign-in");
  const signOutBtn = $("sign-out");
  const openAdminBtn = $("open-admin");
  const userPill = $("user-pill");
  const userDisplay = $("user-display");
  const userRoleChip = $("user-role-chip");

  const backdrop = $("modal-backdrop");
  const confirmBackdrop = $("confirm-backdrop");
  const confirmDialog = $("confirm-dialog");
  const confirmTitle = $("confirm-title");
  const confirmMessage = $("confirm-message");
  const confirmDetail = $("confirm-detail");
  const confirmIcon = $("confirm-icon");
  const confirmClassFields = $("confirm-class-fields");
  const confirmGrade = $("confirm-grade");
  const confirmSection = $("confirm-section");
  const confirmError = $("confirm-error");
  const confirmCancel = $("confirm-cancel");
  const confirmSubmit = $("confirm-submit");
  const ongoingPanel = $("ongoing-panel");
  const modalDialog = $("modal-dialog");
  const modalTitle = $("modal-title");
  const modalSubtitle = $("modal-subtitle");

  const homeworkForm = $("homework-form");
  const feedbackForm = $("feedback-form");
  const feedbackCategory = $("feedback-category");
  const feedbackMessage = $("feedback-message");
  const feedbackError = $("feedback-error");
  const feedbackSubmit = $("feedback-submit");
  const feedbackComposeStep = $("feedback-compose-step");
  const feedbackConfirmStep = $("feedback-confirm-step");
  const feedbackComposeActions = $("feedback-compose-actions");
  const feedbackConfirmActions = $("feedback-confirm-actions");
  const feedbackCharCount = $("feedback-char-count");
  const feedbackPreviewCategory = $("feedback-preview-category");
  const feedbackPreviewMessage = $("feedback-preview-message");
  const feedbackBack = $("feedback-back");
  const homeworkGrade = $("homework-grade");
  const homeworkSection = $("homework-section");
  const homeworkSubject = $("homework-subject");
  const homeworkStart = $("homework-start");
  const homeworkEnd = $("homework-end");
  const homeworkEndWrap = $("homework-end-wrap");
  const homeworkStartLabel = $("homework-start-label");
  const dateRangeFields = $("date-range-fields");
  const singleDayToggle = $("single-day-toggle");
  const dateDurationPill = $("date-duration-pill");
  const homeworkDescription = $("homework-description");
  const keepOpenRow = $("keep-open-row");
  const keepModalOpen = $("keep-modal-open");
  const homeworkSubmit = $("homework-submit");
  const formError = $("form-error");

  const loginView = $("login-view");
  const loginForm = $("login-form");
  const googleLoginBtn = $("google-login-btn");
  const googleLoginLabel = $("google-login-label");
  const loginEmail = $("login-email");
  const loginPassword = $("login-password");
  const loginError = $("login-error");
  const loginInfo = $("login-info");
  const loginSubmit = $("login-submit");

  const adminView = $("admin-view");
  const inviteForm = $("invite-form");
  const inviteEmail = $("invite-email");
  const inviteRole = $("invite-role");
  const inviteNote = $("invite-note");
  const inviteGrade = $("invite-grade");
  const inviteSection = $("invite-section");
  const inviteGradeWrap = $("invite-grade-wrap");
  const inviteSectionWrap = $("invite-section-wrap");
  const inviteSubmit = $("invite-submit");
  const adminError = $("admin-error");
  const adminTabEditors = $("admin-tab-editors");
  const adminTabInvites = $("admin-tab-invites");
  const adminTabFeedback = $("admin-tab-feedback");
  const adminEditorsList = $("admin-editors-list");
  const adminInvitesList = $("admin-invites-list");
  const adminFeedbackList = $("admin-feedback-list");

  if (appCheckInitError) {
    setServiceNotice("Güvenlik doğrulaması başlatılamadı. Sayfayı yenile veya başka bir ağ dene.", "appCheck");
  }

  function isEditor() {
    return userRole === "editor" || userRole === "admin";
  }

  function isAdmin() {
    return userRole === "admin";
  }

  function extractRoleAndClass(data = {}) {
    const role = data.role === "admin" ? "admin" : "editor";
    const grade = role === "editor" && grades.includes(data.grade) ? data.grade : null;
    const section = role === "editor" && sections.includes(data.section) ? data.section : null;
    return { role, grade, section };
  }

  function hasValidAssignedClass() {
    return grades.includes(userAssignedGrade) && sections.includes(userAssignedSection);
  }

  function assignedClassLabel() {
    return hasValidAssignedClass() ? `${userAssignedGrade}-${userAssignedSection}` : null;
  }

  function isEditorForClass(grade, section) {
    return userRole === "editor" &&
      hasValidAssignedClass() &&
      userAssignedGrade === grade &&
      userAssignedSection === section;
  }

  function canAddHomeworkToClass(grade, section) {
    return isAdmin() || isEditorForClass(grade, section);
  }

  function resetUserRoleState() {
    userRole = null;
    userAssignedGrade = null;
    userAssignedSection = null;
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    }[char]));
  }

  function normalizeEmail(email) {
    return String(email || "").trim().toLowerCase();
  }

  function isValidEmail(email) {
    return typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  function dateKey(date) {
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0")
    ].join("-");
  }

  function startOfDay(date) {
    const day = new Date(date);
    day.setHours(0, 0, 0, 0);
    return day;
  }

  function refreshToday() {
    const nextToday = startOfDay(new Date());
    if (dateKey(nextToday) === dateKey(today)) return false;
    today = nextToday;
    return true;
  }

  function isValidDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const year = Number(value.slice(0, 4));
    if (year < 2000 || year > 2100) return false;
    const parsed = new Date(value + "T00:00:00");
    return !Number.isNaN(parsed.getTime()) && dateKey(parsed) === value;
  }

  function parseDate(value) {
    const [y, m, d] = value.split("-").map(Number);
    const parsed = new Date(0);
    parsed.setHours(0, 0, 0, 0);
    parsed.setFullYear(y, m - 1, d);
    return parsed;
  }

  function addDays(date, amount) {
    const next = new Date(date);
    next.setDate(next.getDate() + amount);
    return next;
  }

  function pastCutoffKey() {
    return dateKey(addDays(today, -14));
  }

  function computeHomeworkExpireAt(endKey) {
    // Teslim gününün Türkiye saatiyle bitişinden 60 gün (yaklaşık 2 ay) sonrası
    const [year, month, day] = endKey.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day + 61, -3, 0, 0, 0));
  }

  function daysBetweenInclusive(startKey, endKey) {
    if (!isValidDate(startKey) || !isValidDate(endKey) || endKey < startKey) return 0;
    const toUtcDay = (key) => {
      const [year, month, day] = key.split("-").map(Number);
      const date = new Date(0);
      date.setUTCHours(0, 0, 0, 0);
      date.setUTCFullYear(year, month - 1, day);
      return date.getTime();
    };
    const startUtc = toUtcDay(startKey);
    const endUtc = toUtcDay(endKey);
    return Math.round((endUtc - startUtc) / 86400000) + 1;
  }

  function formatDurationLabel(startKey, endKey) {
    const days = daysBetweenInclusive(startKey, endKey);
    if (days <= 0) return "Geçersiz tarih";
    if (days === 1) return "Tek gün";
    if (days === 7) return "1 hafta";
    return days + " gün";
  }

  function formatDate(date, options) {
    return new Intl.DateTimeFormat("tr-TR", options).format(date);
  }

  function subjectStyleAttr(subject) {
    const clean = String(subject || "").trim().toLocaleLowerCase("tr-TR");
    let hash = 0;
    for (let i = 0; i < clean.length; i += 1) {
      hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
    }
    const theme = subjectPalette[hash % subjectPalette.length];
    return `--item-color:${theme.color};--item-bg:${theme.bg};--item-text:${theme.text}`;
  }

  function getTimestampMs(value) {
    if (!value) return Number.MAX_SAFE_INTEGER;
    if (typeof value.toMillis === "function") return value.toMillis();
    if (typeof value.seconds === "number") return value.seconds * 1000;
    return Number.MAX_SAFE_INTEGER;
  }

  function compareHomework(a, b) {
    if (a.start !== b.start) return a.start.localeCompare(b.start);
    if (a.end !== b.end) return a.end.localeCompare(b.end);
    const subjCmp = a.subject.localeCompare(b.subject, "tr-TR");
    if (subjCmp !== 0) return subjCmp;
    const tsA = getTimestampMs(a.createdAt);
    const tsB = getTimestampMs(b.createdAt);
    if (tsA !== tsB) return tsA - tsB;
    return a.id.localeCompare(b.id);
  }

  function isMultiDayHomework(item) {
    return Boolean(item && item.start < item.end);
  }

  function compareByDueDate(a, b) {
    if (a.end !== b.end) return a.end.localeCompare(b.end);
    if (a.start !== b.start) return a.start.localeCompare(b.start);
    return compareHomework(a, b);
  }

  function relativeDueLabel(item) {
    const todayStr = dateKey(today);
    if (item.end < todayStr) return "Süresi doldu";
    const remaining = daysBetweenInclusive(todayStr, item.end) - 1;
    if (remaining <= 0) return "Bugün son gün";
    if (remaining === 1) return "Yarın teslim";
    return `${remaining} gün kaldı`;
  }

  function ongoingMultiDayHomework() {
    const todayStr = dateKey(today);
    const tomorrowStr = dateKey(addDays(today, 1));
    return homework
      .filter((item) =>
        isMultiDayHomework(item) &&
        item.start <= todayStr &&
        item.end > tomorrowStr
      )
      .sort(compareByDueDate);
  }

  function tomorrowDueHomework() {
    const tomorrowStr = dateKey(addDays(today, 1));
    return homework
      .filter((item) => item.end === tomorrowStr)
      .sort(compareByDueDate);
  }

  function dayBucketsFor(key) {
    const todayStr = dateKey(today);
    const cutoffStr = pastCutoffKey();
    const allowed = homework.filter((item) =>
      item.end >= todayStr || (showPastHomework && item.end >= cutoffStr)
    );
    const dueItems = allowed
      .filter((item) => item.end >= todayStr && item.end === key)
      .sort(compareByDueDate);
    const ongoingItems = allowed
      .filter((item) => item.end >= todayStr && item.start <= key && item.end > key)
      .sort(compareByDueDate);
    const pastItems = allowed
      .filter((item) => item.end < todayStr && item.start <= key && item.end >= key)
      .sort((a, b) => compareByDueDate(b, a));
    return { dueItems, ongoingItems, pastItems };
  }

  function parseClassCode(raw) {
    if (!raw || typeof raw !== "string") return null;
    const match = raw.trim().toUpperCase().match(/^(\d{1,2})[-_\s]?([A-F])$/);
    if (!match) return null;
    const [, grade, section] = match;
    if (!grades.includes(grade) || !sections.includes(section)) return null;
    return { grade, section };
  }

  function showToast(message) {
    const toast = $("toast");
    toast.textContent = message;
    toast.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("show"), 2800);
  }

  function setServiceNotice(message, source = "auth") {
    serviceNotices[source] = message;
    const notice = $("service-notice");
    const visibleMessage = serviceNotices.appCheck || serviceNotices.auth ||
      serviceNotices.route || serviceNotices.homework;
    notice.textContent = visibleMessage;
    notice.hidden = !visibleMessage;
  }

  function setError(el, message) {
    el.textContent = message || "";
    el.hidden = !message;
  }

  function closeConfirmDialog(result = { confirmed: false }) {
    if (!confirmBackdrop.classList.contains("open")) return;
    confirmBackdrop.classList.remove("open");
    confirmBackdrop.setAttribute("aria-hidden", "true");
    confirmSubmit.disabled = false;
    confirmCancel.disabled = false;
    confirmBusy = false;
    const resolve = confirmResolve;
    confirmResolve = null;
    if (confirmTriggerEl && document.body.contains(confirmTriggerEl)) {
      confirmTriggerEl.focus();
    }
    confirmTriggerEl = null;
    if (resolve) resolve(result);
  }

  function openConfirmDialog({
    title,
    message,
    detail = "",
    confirmLabel = "Onayla",
    cancelLabel = "Vazgeç",
    danger = true,
    classSelection = null,
    onConfirm = null
  } = {}) {
    if (confirmBackdrop.classList.contains("open")) {
      return Promise.resolve({ confirmed: false });
    }
    confirmTriggerEl = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

    confirmTitle.textContent = title || "İşlem onayı";
    confirmMessage.textContent = message || "Bu işlemi onaylıyor musun?";
    confirmDetail.textContent = detail;
    confirmDetail.hidden = !detail;
    confirmSubmit.textContent = confirmLabel;
    confirmCancel.textContent = cancelLabel;
    confirmSubmit.className = danger ? "danger-primary-btn" : "primary-btn";
    confirmIcon.classList.toggle("confirm-icon-danger", danger);
    confirmIcon.classList.toggle("confirm-icon-accent", !danger);
    setError(confirmError, "");

    confirmClassFields.hidden = !classSelection;
    if (classSelection) {
      confirmGrade.replaceChildren(new Option("Sınıf düzeyi seç", ""));
      grades.forEach((grade) => confirmGrade.add(new Option(`${grade}. Sınıf`, grade)));
      confirmSection.replaceChildren(new Option("Şube seç", ""));
      sections.forEach((section) => confirmSection.add(new Option(`${section} Şubesi`, section)));
      confirmGrade.value = classSelection.grade || "";
      confirmSection.value = classSelection.section || "";
    }

    confirmBackdrop.classList.add("open");
    confirmBackdrop.setAttribute("aria-hidden", "false");
    confirmSubmit.disabled = false;
    confirmCancel.disabled = false;
    confirmCancel.focus();

    return new Promise((resolve) => {
      confirmResolve = resolve;
      confirmSubmit.onclick = async () => {
        if (confirmBusy) return;
        setError(confirmError, "");

        let result = { confirmed: true };
        if (classSelection) {
          const grade = confirmGrade.value;
          const section = confirmSection.value;
          if (!grades.includes(grade) || !sections.includes(section)) {
            setError(confirmError, "Sınıf düzeyi ve şube seçimini tamamla.");
            confirmGrade.focus();
            return;
          }
          result = { confirmed: true, grade, section };
        }

        confirmBusy = true;
        confirmSubmit.disabled = true;
        confirmCancel.disabled = true;
        try {
          if (!navigator.onLine) {
            setError(confirmError, "İnternet bağlantısı yok. Bağlantını kontrol edip tekrar dene.");
            confirmBusy = false;
            confirmSubmit.disabled = false;
            confirmCancel.disabled = false;
            return;
          }
          if (onConfirm) await onConfirm(result);
          closeConfirmDialog(result);
        } catch (error) {
          console.error("Onay işlemi başarısız.", error);
          confirmBusy = false;
          confirmSubmit.disabled = false;
          confirmCancel.disabled = false;
          setError(confirmError, "İşlem tamamlanamadı. Tekrar dene.");
        }
      };
    });
  }

  function updateClassAddButtons() {
    const canAddHere = currentScreen === "panel" && canAddHomeworkToClass(selectedGrade, selectedSection);
    $("open-modal").hidden = !canAddHere;
    $("agenda-add-btn").hidden = !canAddHere;
  }

  function updateAuthUI() {
    const signedIn = Boolean(currentUser && isEditor());
    const editorWithoutClass = signedIn && !isAdmin() && !hasValidAssignedClass();
    const enterHomework = $("enter-homework");
    signInBtn.hidden = signedIn;
    signOutBtn.hidden = !signedIn;
    openAdminBtn.hidden = !isAdmin();
    userPill.hidden = !signedIn;
    updateClassAddButtons();
    const enterHomeworkLabel = document.querySelector("#enter-homework .landing-btn-text > span");
    if (enterHomeworkLabel) {
      enterHomeworkLabel.textContent = signedIn
        ? (isAdmin() ? "Ödev ekle" : (assignedClassLabel() ? `Ödev ekle (${assignedClassLabel()})` : "Sınıf atanmadı"))
        : "Editör Girişi";
    }
    if (enterHomework) enterHomework.disabled = editorWithoutClass;

    if (signedIn) {
      userDisplay.textContent = currentUser.displayName || currentUser.email || "Hesap";
      if (isAdmin()) {
        userRoleChip.textContent = "Yönetici";
        userRoleChip.className = "role-chip admin";
      } else if (isEditor()) {
        userRoleChip.textContent = hasValidAssignedClass()
          ? `${assignedClassLabel()} Editörü`
          : "Sınıf atanmadı";
        userRoleChip.className = "role-chip editor";
      }
      if (editorWithoutClass) {
        setServiceNotice("Hesabına henüz sınıf atanmamış. Ödev eklemek için yöneticiden sınıf atamasını iste.", "auth");
      } else if (isAdmin() || hasValidAssignedClass()) {
        setServiceNotice("", "auth");
      }
    }

    if (currentScreen === "panel") {
      renderPanel();
    }
  }

  function populateHomeworkSelects() {
    homeworkGrade.replaceChildren();
    homeworkGrade.add(new Option("Sınıf düzeyi seç", ""));
    grades.forEach((grade) => homeworkGrade.add(new Option(grade + ". sınıf", grade)));
    homeworkSection.replaceChildren();
    homeworkSection.add(new Option("Şube seç", ""));
    sections.forEach((section) => homeworkSection.add(new Option(section + " Şubesi", section)));
  }

  function populateInviteClassSelects() {
    inviteGrade.replaceChildren(new Option("Sınıf seç", ""));
    grades.forEach((grade) => inviteGrade.add(new Option(grade + ". sınıf", grade)));
    inviteSection.replaceChildren(new Option("Şube seç", ""));
    sections.forEach((section) => inviteSection.add(new Option(section + " Şubesi", section)));
  }

  function syncInviteRoleFields() {
    const isInviteEditor = inviteRole.value !== "admin";
    inviteGradeWrap.hidden = !isInviteEditor;
    inviteSectionWrap.hidden = !isInviteEditor;
    inviteGrade.required = isInviteEditor;
    inviteSection.required = isInviteEditor;
    inviteGrade.disabled = !isInviteEditor;
    inviteSection.disabled = !isInviteEditor;
    if (!isInviteEditor) {
      inviteGrade.value = "";
      inviteSection.value = "";
    }
  }

  function resetClassPicker() {
    classGradeSelect.value = "";
    classSectionSelect.replaceChildren(new Option("Önce sınıf düzeyi seç", ""));
    classSectionSelect.disabled = true;
    classPickerForm.querySelector('button[type="submit"]').disabled = true;
  }

  function populateClassPicker() {
    classGradeSelect.replaceChildren(new Option("Sınıf düzeyi seç", ""));
    grades.forEach((grade) => {
      classGradeSelect.add(new Option(`${grade}. Sınıf`, grade));
    });
    resetClassPicker();
  }

  function updateClassPicker() {
    const hasGrade = grades.includes(classGradeSelect.value);
    const hasSection = sections.includes(classSectionSelect.value);
    classPickerForm.querySelector('button[type="submit"]').disabled = !(hasGrade && hasSection);
  }

  /* ==================== YÖNLENDİRME (ROUTING) ==================== */
  function navigateTo(hash, replace = false) {
    if (replace) {
      history.replaceState(null, "", hash || "#");
      applyRouteFromHash();
      return;
    }
    if (window.location.hash === hash) {
      applyRouteFromHash();
      return;
    }
    window.location.hash = hash;
  }

  function applyRouteFromHash() {
    setServiceNotice("", "route");
    const raw = (window.location.hash || "").replace(/^#\/?/, "");
    if (!raw || raw === "baslangic") {
      showWelcomeScreen();
      return;
    }
    if (raw === "siniflar") {
      showClassesScreen();
      return;
    }
    if (raw.startsWith("sinif/")) {
      let classCode;
      try {
        classCode = decodeURIComponent(raw.slice(6));
      } catch (error) {
        if (!(error instanceof URIError)) throw error;
        console.error("Sınıf bağlantısı çözümlenemedi.", error);
        history.replaceState(null, "", "#siniflar");
        setServiceNotice("Sınıf bağlantısı geçersiz. Lütfen sınıfını yeniden seç.", "route");
        showClassesScreen();
        return;
      }
      const parsed = parseClassCode(classCode);
      if (parsed) {
        showClassPanelScreen(parsed.grade, parsed.section);
        return;
      }
    }
    showClassesScreen();
  }

  function updateNavButtons() {
    navClassesBtn.hidden = currentScreen !== "panel";
  }

  function showWelcomeScreen() {
    currentScreen = "welcome";
    unsubscribeHomework();
    welcomeScreen.hidden = false;
    classesScreen.hidden = true;
    classPanelScreen.hidden = true;
    document.title = "Ödev Takip";
    updateNavButtons();
  }

  function showClassesScreen() {
    currentScreen = "classes";
    unsubscribeHomework();
    welcomeScreen.hidden = true;
    classesScreen.hidden = false;
    classPanelScreen.hidden = true;
    document.title = "Sınıfını seç • Ödev Takip";
    updateNavButtons();
    resetClassPicker();
  }

  function showClassPanelScreen(grade, section) {
    const changedClass = grade !== selectedGrade || section !== selectedSection;
    selectedGrade = grade;
    selectedSection = section;
    currentScreen = "panel";

    welcomeScreen.hidden = true;
    classesScreen.hidden = true;
    classPanelScreen.hidden = false;
    classPanelScreen.setAttribute("data-grade", grade);
    document.title = `${grade}-${section} Sınıfı • Ödev Takip`;
    updateNavButtons();
    updateClassAddButtons();

    $("panel-emblem").textContent = `${grade}-${section}`;
    $("panel-title").textContent = "Ödevler";

    if (changedClass || !homeworkUnsubscribe) {
      if (changedClass) {
        showPastHomework = false;
        showAllOngoing = false;
        highlightedHomeworkId = null;
        pinnedHomeworkId = null;
      }
      homework = [];
      subscribeClassHomework(grade, section);
    }
    renderPanel();
  }

  /* ==================== FIRESTORE SINIF DİNLEYİCİSİ ==================== */
  function unsubscribeHomework() {
    if (homeworkUnsubscribe) {
      homeworkUnsubscribe();
      homeworkUnsubscribe = null;
    }
    homeworkSubToken += 1;
  }

  function subscribeClassHomework(grade, section) {
    unsubscribeHomework();
    const myToken = homeworkSubToken;
    setServiceNotice(`${grade}-${section} sınıfı ödevleri yükleniyor...`, "homework");

    // Aktif ödevler + son 14 gün (daha eskisi firestore.rules ile ziyaretçilere kapalıdır)
    const q = query(
      collection(db, "homework"),
      where("grade", "==", grade),
      where("section", "==", section),
      where("end", ">=", pastCutoffKey()),
      limit(500)
    );

    homeworkUnsubscribe = onSnapshot(q, (snapshot) => {
      if (myToken !== homeworkSubToken) return;
      homework = snapshot.docs
        .map((snap) => ({ id: snap.id, ...snap.data() }))
        .filter((item) =>
          grades.includes(item.grade) &&
          sections.includes(item.section) &&
          typeof item.subject === "string" &&
          typeof item.description === "string" &&
          isValidDate(item.start) &&
          isValidDate(item.end) &&
          item.end >= item.start
        )
        .sort(compareHomework);
      setServiceNotice(snapshot.size === 500
        ? "Bu sınıfta en fazla 500 ödev gösteriliyor."
        : "", "homework");
      if (currentScreen === "panel") renderPanel();
    }, (error) => {
      if (myToken !== homeworkSubToken) return;
      console.error("Firestore sınıf ödevleri okunamadı.", error);
      const message = String(error.code || "").startsWith("app-check/")
        ? "Güvenlik doğrulaması başarısız. Başka bir ağ deneyip sayfayı yenile."
        : error.code === "failed-precondition"
          ? "Ödevler şu an yüklenemiyor. Biraz sonra tekrar dene."
          : error.code === "permission-denied"
            ? "Ödevler yüklenemedi. Cihazının tarih ve saat ayarını kontrol et."
            : error.code === "unavailable"
              ? "Ödevler yüklenemedi. İnternet bağlantını kontrol edip tekrar dene."
              : "Ödevler yüklenemedi. Biraz sonra tekrar dene.";
      setServiceNotice(message, "homework");
    });
  }

  /* ==================== SINIF PANELİ RENDER ==================== */
  function visibleHomework() {
    const todayStr = dateKey(today);
    return homework.filter((item) => item.end >= todayStr);
  }

  function recentPastHomework() {
    const todayStr = dateKey(today);
    const cutoffStr = pastCutoffKey();
    return homework
      .filter((item) => item.end < todayStr && item.end >= cutoffStr)
      .sort((a, b) => {
        if (a.end !== b.end) return b.end.localeCompare(a.end);
        if (a.start !== b.start) return b.start.localeCompare(a.start);
        return a.subject.localeCompare(b.subject, "tr-TR");
      });
  }

  function updatePanelStats() {
    const activeCount = visibleHomework().length;
    const pastCount = recentPastHomework().length;
    $("panel-total-count").textContent = `${activeCount} aktif`;
    $("panel-upcoming-count").textContent = `${pastCount} geçmiş`;
    const pastBtn = $("toggle-past-btn");
    pastBtn.textContent = showPastHomework
      ? `Geçmiş ödevleri gizle (${pastCount})`
      : `Geçmiş ödevleri göster (${pastCount})`;
    pastBtn.setAttribute("aria-pressed", String(showPastHomework));
    pastBtn.classList.toggle("active", showPastHomework);
  }

  function applyRangeHighlight(homeworkId) {
    highlightedHomeworkId = homeworkId || null;
    const grid = $("calendar-grid");
    if (grid) {
      grid.querySelectorAll(".day.range-active, .day.range-start, .day.range-end").forEach((cell) => {
        cell.classList.remove("range-active", "range-start", "range-end");
      });
    }
    ongoingPanel.querySelectorAll(".ongoing-chip.active").forEach((el) => {
      el.classList.remove("active");
    });
    if (!highlightedHomeworkId) return;
    const item = homework.find((h) => h.id === highlightedHomeworkId);
    if (!item) {
      highlightedHomeworkId = null;
      if (pinnedHomeworkId === homeworkId) pinnedHomeworkId = null;
      return;
    }
    if (grid) {
      grid.querySelectorAll(".day").forEach((cell) => {
        const key = cell.dataset.date;
        if (key >= item.start && key <= item.end) {
          cell.classList.add("range-active");
          if (key === item.start) cell.classList.add("range-start");
          if (key === item.end) cell.classList.add("range-end");
        }
      });
    }
    ongoingPanel.querySelectorAll("[data-ongoing-id]").forEach((el) => {
      if (el.dataset.ongoingId === item.id) el.classList.add("active");
    });
  }

  function renderOngoingPanel() {
    if (currentScreen !== "panel" || panelView !== "calendar") {
      ongoingPanel.hidden = true;
      return;
    }
    const tomorrowItems = tomorrowDueHomework();
    const ongoingItems = ongoingMultiDayHomework();
    if (!tomorrowItems.length && !ongoingItems.length) {
      ongoingPanel.hidden = true;
      ongoingPanel.innerHTML = "";
      return;
    }
    ongoingPanel.hidden = false;
    const visibleOngoingItems = showAllOngoing ? ongoingItems : ongoingItems.slice(0, 3);
    ongoingPanel.innerHTML = `
      ${tomorrowItems.length ? `
        <div class="ongoing-group">
          <div class="ongoing-head">
            <h2 class="ongoing-title">Yarın teslim <span class="count-badge">${tomorrowItems.length}</span></h2>
          </div>
          <div class="ongoing-list">
            ${tomorrowItems.map((item) => `
              <button type="button" class="ongoing-chip due-tomorrow" data-ongoing-id="${escapeHtml(item.id)}" style="${subjectStyleAttr(item.subject)}">
                <span class="ongoing-subject">${escapeHtml(item.subject)}</span>
                ${isMultiDayHomework(item) ? `<span class="ongoing-range">${formatDate(parseDate(item.start), { day: "numeric", month: "short" })} – ${formatDate(parseDate(item.end), { day: "numeric", month: "short" })}</span>` : ""}
              </button>
            `).join("")}
          </div>
        </div>
      ` : ""}
      ${ongoingItems.length ? `
        <div class="ongoing-group">
          <div class="ongoing-head">
            <h2 class="ongoing-title">Devam eden ödevler <span class="count-badge">${ongoingItems.length}</span></h2>
            ${ongoingItems.length > 3 ? `<button type="button" class="ongoing-toggle" id="toggle-ongoing-btn">${showAllOngoing ? "Daha az göster" : `Tümünü göster (${ongoingItems.length})`}</button>` : ""}
          </div>
          <div class="ongoing-list">
            ${visibleOngoingItems.map((item) => `
              <button type="button" class="ongoing-chip" data-ongoing-id="${escapeHtml(item.id)}" style="${subjectStyleAttr(item.subject)}">
            <span class="ongoing-subject">${escapeHtml(item.subject)}</span>
            <span class="ongoing-range">${formatDate(parseDate(item.start), { day: "numeric", month: "short" })} – ${formatDate(parseDate(item.end), { day: "numeric", month: "short" })}</span>
            <span class="ongoing-due-pill">${escapeHtml(relativeDueLabel(item))}</span>
          </button>
            `).join("")}
          </div>
        </div>
      ` : ""}
    `;

    ongoingPanel.querySelectorAll("[data-ongoing-id]").forEach((chip) => {
      chip.addEventListener("mouseenter", () => applyRangeHighlight(chip.dataset.ongoingId));
      chip.addEventListener("focus", () => applyRangeHighlight(chip.dataset.ongoingId));
      chip.addEventListener("mouseleave", () => applyRangeHighlight(pinnedHomeworkId));
      chip.addEventListener("blur", () => applyRangeHighlight(pinnedHomeworkId));
      chip.addEventListener("click", () => {
        const item = homework.find((h) => h.id === chip.dataset.ongoingId);
        if (!item) return;
        if (pinnedHomeworkId === item.id) {
          pinnedHomeworkId = null;
          highlightedHomeworkId = null;
          applyRangeHighlight(null);
          return;
        }
        pinnedHomeworkId = item.id;
        highlightedHomeworkId = item.id;
        selectedDate = parseDate(item.end);
        shownMonth = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
        renderCalendar();
        renderAgenda();
        applyRangeHighlight(item.id);
      });
    });

    const toggleBtn = $("toggle-ongoing-btn");
    if (toggleBtn) {
      toggleBtn.addEventListener("click", () => {
        showAllOngoing = !showAllOngoing;
        renderOngoingPanel();
        applyRangeHighlight(highlightedHomeworkId || pinnedHomeworkId);
      });
    }
  }

  function renderCalendar() {
    refreshToday();
    $("month-title").textContent = `${monthNames[shownMonth.getMonth()]} ${shownMonth.getFullYear()}`;
    $("today-btn").hidden = shownMonth.getFullYear() === today.getFullYear() &&
      shownMonth.getMonth() === today.getMonth();
    const grid = $("calendar-grid");
    const first = new Date(shownMonth.getFullYear(), shownMonth.getMonth(), 1);
    const last = new Date(shownMonth.getFullYear(), shownMonth.getMonth() + 1, 0);
    const mondayOffset = (first.getDay() + 6) % 7;
    const gridStart = new Date(first);
    gridStart.setDate(first.getDate() - mondayOffset);
    const totalWeeks = Math.ceil((mondayOffset + last.getDate()) / 7);
    const todayStr = dateKey(today);
    const selectedStr = dateKey(selectedDate);

    let html = `<div class="calendar-row" role="row">` +
      weekdays.map((day) => `<div class="weekday" role="columnheader">${day}</div>`).join("") +
      `</div>`;

    for (let week = 0; week < totalWeeks; week += 1) {
      html += `<div class="calendar-row" role="row">`;
      for (let dayIdx = 0; dayIdx < 7; dayIdx += 1) {
        const index = week * 7 + dayIdx;
        const date = addDays(gridStart, index);
        const key = dateKey(date);
        const { dueItems, ongoingItems, pastItems } = dayBucketsFor(key);
        const pastDueItems = pastItems.filter((item) => item.end === key);
        const cellLabelItems = dueItems.concat(pastDueItems);
        const classes = ["day"];
        if (date.getMonth() !== shownMonth.getMonth()) classes.push("outside");
        if (key === todayStr) classes.push("today");
        if (key === selectedStr) classes.push("selected");

        const labels = cellLabelItems.slice(0, 3).map((item) => {
          const pastClass = item.end < todayStr ? " past" : "";
          const dueEndClass = isMultiDayHomework(item) && item.end === key ? " due-end" : "";
          return `<span class="day-item${pastClass}${dueEndClass}" style="${subjectStyleAttr(item.subject)}" title="${escapeHtml(item.subject + ": " + item.description)}"><span class="day-item-text">${escapeHtml(item.subject)}</span>${dueEndClass ? `<span class="day-item-badge">son</span>` : ""}</span>`;
        }).join("");
        const more = cellLabelItems.length > 3 ? `<span class="more-items">+${cellLabelItems.length - 3} ödev</span>` : "";
        const countDot = cellLabelItems.length >= 2 ? `<span class="day-count-dot" title="${cellLabelItems.length} ödev">${cellLabelItems.length}</span>` : "";
        const dots = cellLabelItems.slice(0, 4).map((item) =>
          `<span class="day-dot${isMultiDayHomework(item) ? " dot-end" : ""}${item.end < todayStr ? " past" : ""}" style="${subjectStyleAttr(item.subject)}"></span>`
        ).join("") + (cellLabelItems.length > 4 ? `<span class="more-dots">+${cellLabelItems.length - 4}</span>` : "");
        const titleLines = cellLabelItems.map((item) => `• ${item.subject}`);
        if (ongoingItems.length) titleLines.push(`${ongoingItems.length} devam eden ödev`);
        const cellTitle = titleLines.length
          ? `${formatDate(date, { dateStyle: "full" })}\n${titleLines.join("\n")}`
          : formatDate(date, { dateStyle: "full" });

        html += `
          <button type="button" class="${classes.join(" ")}" role="gridcell" data-date="${key}" title="${escapeHtml(cellTitle)}" aria-label="${escapeHtml(formatDate(date, { dateStyle: "full" }) + (cellLabelItems.length ? ", " + cellLabelItems.length + " teslim" : "") + (ongoingItems.length ? ", " + ongoingItems.length + " devam eden ödev" : ""))}" aria-selected="${key === selectedStr}">
            <span class="day-top-row">
              <span class="day-number">${date.getDate()}</span>
              ${countDot}
            </span>
            <span class="day-items">${labels}${more}</span>
            <span class="day-dots">${dots}</span>
          </button>
        `;
      }
      html += `</div>`;
    }

    grid.innerHTML = html;
    grid.querySelectorAll(".day").forEach((btn) => {
      btn.addEventListener("click", () => {
        const selectedKey = btn.dataset.date;
        pinnedHomeworkId = null;
        highlightedHomeworkId = null;
        selectedDate = parseDate(selectedKey);
        if (selectedDate.getMonth() !== shownMonth.getMonth() || selectedDate.getFullYear() !== shownMonth.getFullYear()) {
          shownMonth = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
        }
        renderCalendar();
        grid.querySelector(`[data-date="${selectedKey}"]`)?.focus({ preventScroll: true });
        renderAgenda();
      });
    });
    if (pinnedHomeworkId || highlightedHomeworkId) {
      applyRangeHighlight(highlightedHomeworkId || pinnedHomeworkId);
    }
  }

  function buildTaskCardHtml(item, options = {}) {
    const groupRole = options && typeof options === "object" ? options.groupRole : null;
    const range = item.start === item.end
      ? formatDate(parseDate(item.start), { day: "numeric", month: "long" })
      : `${formatDate(parseDate(item.start), { day: "numeric", month: "short" })} – ${formatDate(parseDate(item.end), { day: "numeric", month: "short" })}`;
    const isPast = item.end < dateKey(today);
    const todayStr = dateKey(today);
    const tomorrowStr = dateKey(addDays(today, 1));
    const actions = canManageHomework(item) ? `
      <div class="task-actions">
        <button type="button" class="task-icon-btn" data-edit="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.subject)} ödevini düzenle" title="Düzenle">
          <svg viewBox="0 0 24 24" fill="none"><path d="M14.5 5.5 18.5 9.5M5 19l3.75-.75L19.25 7.75a1.4 1.4 0 0 0 0-2l-1-1a1.4 1.4 0 0 0-2 0L5.75 15.25 5 19Z" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <button type="button" class="task-icon-btn delete" data-delete="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.subject)} ödevini sil" title="Sil">
          <svg viewBox="0 0 24 24" fill="none"><path d="M4.75 7h14.5m-9.5 0V4.75h4.5V7m-7.5 0 .7 12.25h8.1L16.25 7M10 10.5v5.5m4-5.5v5.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      </div>
    ` : "";

    return `
      <article class="task-card${isPast ? " past" : ""}${groupRole === "ongoing" ? " ongoing-card" : ""}" data-homework-id="${escapeHtml(item.id)}" style="${subjectStyleAttr(item.subject)}">
        <div class="task-top">
          <div>
            <div class="task-pill-row">
              <span class="subject-pill">${escapeHtml(item.subject)}</span>
              ${groupRole !== "past" && isPast ? `<span class="past-tag">Süresi doldu</span>` : ""}
              ${!isPast && groupRole === "ongoing"
        ? (item.start <= todayStr
          ? `<span class="due-badge ongoing">Devam ediyor</span>`
          : `<span class="due-badge upcoming">Henüz başlamadı</span>`)
        : ""}
            </div>
            <div class="task-meta">${escapeHtml(item.grade)}-${escapeHtml(item.section)} sınıfı${item.updatedAt ? " • düzenlendi" : ""}</div>
          </div>
          ${actions}
        </div>
        <p class="task-description">${escapeHtml(item.description)}</p>
        <div class="task-due">
          <span class="task-due-left">
            <svg viewBox="0 0 24 24" fill="none"><path d="M7 3.75h10A2.25 2.25 0 0 1 19.25 6v13A1.25 1.25 0 0 1 18 20.25H6A1.25 1.25 0 0 1 4.75 19V6A2.25 2.25 0 0 1 7 3.75Z" stroke="currentColor" stroke-width="1.7"/><path d="M8 3.75V2.5m8 1.25V2.5M8.5 10h7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
            ${escapeHtml(range)}
          </span>
          <span class="task-due-right">
            ${!isPast && !(groupRole === "due" && (item.end === todayStr || item.end === tomorrowStr)) ? `<span class="remaining-tag">${escapeHtml(relativeDueLabel(item))}</span>` : ""}
          </span>
        </div>
      </article>
    `;
  }

  function bindTaskCardActions(root) {
    root.querySelectorAll("[data-edit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = homework.find((h) => h.id === btn.dataset.edit);
        if (item) openHomeworkModal(item);
      });
    });
    root.querySelectorAll("[data-delete]").forEach((btn) => {
      btn.addEventListener("click", () => deleteHomework(btn.dataset.delete, btn));
    });
  }

  function canManageHomework(item) {
    if (!item) return false;
    return isAdmin() || Boolean(
      currentUser &&
      isEditorForClass(item.grade, item.section) &&
      item.createdBy === currentUser.uid
    );
  }

  function renderAgenda() {
    const key = dateKey(selectedDate);
    const todayStr = dateKey(today);
    const tomorrowStr = dateKey(addDays(today, 1));
    const { dueItems, ongoingItems, pastItems } = dayBucketsFor(key);
    const totalCount = dueItems.length + ongoingItems.length + pastItems.length;
    $("agenda-title").textContent = formatDate(selectedDate, { weekday: "long" });
    $("agenda-date").textContent = formatDate(selectedDate, { day: "numeric", month: "long", year: "numeric" });
    $("task-count").textContent = String(totalCount);
    const taskList = $("task-list");

    if (totalCount === 0) {
      const emptyTitle = key === tomorrowStr
        ? "Yarın için ödev yok"
        : key === todayStr
          ? "Bugün için ödev yok"
          : "Seçili gün için ödev yok";
      taskList.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">
            <svg viewBox="0 0 24 24" fill="none"><path d="M7 3.75h10A2.25 2.25 0 0 1 19.25 6v13A1.25 1.25 0 0 1 18 20.25H6A1.25 1.25 0 0 1 4.75 19V6A2.25 2.25 0 0 1 7 3.75Z" stroke="currentColor" stroke-width="1.7"/><path d="M8.5 10h7m-7 4h7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
          </div>
          <strong>${emptyTitle}</strong>
          <span>${!showPastHomework && dateKey(selectedDate) < dateKey(today) ? "Son 14 güne ait ödevleri görmek için üstteki \"Geçmiş ödevleri göster\" düğmesine basabilirsin." : (canAddHomeworkToClass(selectedGrade, selectedSection) ? "Aşağıdaki butonla seçili güne ödev ekleyebilirsin." : "Başka bir gün seçerek kontrol edebilirsin.")}</span>
        </div>
      `;
      return;
    }

    let html = "";
    if (dueItems.length) {
      const dueTitle = key === tomorrowStr
        ? "Yarın teslim"
        : key === todayStr
          ? "Bugün son gün"
          : "Bu tarihte teslim";
      html += `<div class="agenda-group"><h3 class="agenda-group-title">${dueTitle}</h3><div class="agenda-group-grid">${dueItems.map((item) => buildTaskCardHtml(item, { groupRole: "due" })).join("")}</div></div>`;
    }
    if (ongoingItems.length) {
      html += `<div class="agenda-group"><h3 class="agenda-group-title">Bu tarihte devam edenler</h3><div class="agenda-group-grid">${ongoingItems.map((item) => buildTaskCardHtml(item, { groupRole: "ongoing" })).join("")}</div></div>`;
    }
    if (pastItems.length) {
      html += `<div class="agenda-group"><h3 class="agenda-group-title">Geçmiş ödevler</h3><div class="agenda-group-grid">${pastItems.map((item) => buildTaskCardHtml(item, { groupRole: "past" })).join("")}</div></div>`;
    }
    taskList.innerHTML = html;
    bindTaskCardActions(taskList);
    taskList.querySelectorAll("[data-homework-id]").forEach((card) => {
      const item = homework.find((h) => h.id === card.dataset.homeworkId);
      if (!isMultiDayHomework(item)) return;
      card.addEventListener("mouseenter", () => applyRangeHighlight(card.dataset.homeworkId));
      card.addEventListener("focusin", () => applyRangeHighlight(card.dataset.homeworkId));
      card.addEventListener("mouseleave", () => applyRangeHighlight(pinnedHomeworkId));
      card.addEventListener("focusout", (event) => {
        if (!card.contains(event.relatedTarget)) {
          applyRangeHighlight(pinnedHomeworkId);
        }
      });
    });
  }

  function renderAllTasksList() {
    const container = $("all-tasks-container");
    const currentHomework = visibleHomework();
    const pastList = recentPastHomework();
    const todayStr = dateKey(today);
    const tomorrowStr = dateKey(addDays(today, 1));

    if (!currentHomework.length && !(showPastHomework && pastList.length)) {
      const pastHint = pastList.length
        ? "Son 14 güne ait geçmiş ödevleri görmek için üstteki düğmeye basabilirsin."
        : "Yeni ödev eklendiğinde burada listelenecek.";
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">
            <svg viewBox="0 0 24 24" fill="none"><path d="M7 3.75h10A2.25 2.25 0 0 1 19.25 6v13A1.25 1.25 0 0 1 18 20.25H6A1.25 1.25 0 0 1 4.75 19V6A2.25 2.25 0 0 1 7 3.75Z" stroke="currentColor" stroke-width="1.7"/><path d="M8.5 10h7m-7 4h7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>
          </div>
          <strong>${escapeHtml(selectedGrade + "-" + selectedSection)} sınıfında aktif ödev yok</strong>
          <span>${pastHint}</span>
        </div>
      `;
      return;
    }

    let html = "";
    const tomorrowList = currentHomework
      .filter((item) => item.end === tomorrowStr)
      .slice()
      .sort(compareByDueDate);
    const ongoingList = currentHomework
      .filter((item) => isMultiDayHomework(item) && item.start <= todayStr && item.end > tomorrowStr)
      .slice()
      .sort(compareByDueDate);
    const approachingList = currentHomework
      .filter((item) => item.end > tomorrowStr &&
        !(isMultiDayHomework(item) && item.start <= todayStr))
      .slice()
      .sort(compareByDueDate);
    const todayList = currentHomework
      .filter((item) => item.end === todayStr)
      .slice()
      .sort(compareByDueDate);

    const groups = [
      { title: "Bugün son gün", items: todayList, role: "due" },
      { title: "Yarın teslim", items: tomorrowList, role: "due" },
      { title: "Devam eden ödevler", items: ongoingList, role: "ongoing" },
      { title: "Yaklaşan ödevler", items: approachingList, role: "upcoming" }
    ];
    for (const group of groups) {
      if (!group.items.length) continue;
      html += `
        <div class="list-section">
          <h3 class="list-section-title">${group.title} <span class="count-badge">${group.items.length}</span></h3>
          <div class="all-tasks-grid">${group.items.map((item) => buildTaskCardHtml(item, { groupRole: group.role })).join("")}</div>
        </div>
      `;
    }

    if (showPastHomework) {
      html += pastList.length
        ? `
          <div class="list-section">
            <h3 class="list-section-title">Geçmiş Ödevler (Son 14 gün) <span class="count-badge">${pastList.length}</span></h3>
            <div class="all-tasks-grid">${pastList.map((item) => buildTaskCardHtml(item)).join("")}</div>
          </div>
        `
        : `
          <div class="list-section">
            <h3 class="list-section-title">Geçmiş Ödevler (Son 14 gün) <span class="count-badge">0</span></h3>
            <p class="list-empty-note">Son 14 günde süresi dolmuş ödev bulunmuyor.</p>
          </div>
        `;
    }

    container.innerHTML = html;
    bindTaskCardActions(container);
  }

  function renderPanel() {
    refreshToday();
    updatePanelStats();
    const isCalendar = panelView === "calendar";
    $("calendar-view").hidden = !isCalendar;
    $("list-view").hidden = isCalendar;
    $("tab-calendar").classList.toggle("active", isCalendar);
    $("tab-calendar").setAttribute("aria-selected", String(isCalendar));
    $("tab-list").classList.toggle("active", !isCalendar);
    $("tab-list").setAttribute("aria-selected", String(!isCalendar));

    if (isCalendar) {
      renderOngoingPanel();
      renderCalendar();
      renderAgenda();
    } else {
      ongoingPanel.hidden = true;
      renderAllTasksList();
    }
  }

  /* ==================== MODAL YÖNETİMİ ==================== */
  function showModalContainer(mode, { title, subtitle = "", wide = false } = {}) {
    modalDialog.classList.toggle("wide", wide);
    modalTitle.textContent = title;
    modalSubtitle.textContent = subtitle;
    modalSubtitle.hidden = !subtitle;

    homeworkForm.hidden = mode !== "homework";
    feedbackForm.hidden = mode !== "feedback";
    loginView.hidden = mode !== "login";
    adminView.hidden = mode !== "admin";

    if (mode !== "admin") unsubscribeAdminListeners();

    if (!backdrop.classList.contains("open")) {
      lastTriggerEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      backdrop.classList.add("open");
      backdrop.setAttribute("aria-hidden", "false");
    }
  }

  function isHomeworkFormDirty() {
    if (homeworkForm.hidden || !homeworkFormInitial) return false;
    const current = [
      homeworkGrade.value,
      homeworkSection.value,
      homeworkSubject.value,
      homeworkStart.value,
      homeworkEnd.value,
      homeworkDescription.value,
      singleDayToggle.checked
    ];
    return current.some((value, index) => value !== homeworkFormInitial[index]);
  }

  function isFeedbackFormDirty() {
    if (feedbackForm.hidden) return false;
    return Boolean(feedbackCategory.value || feedbackMessage.value.trim());
  }

  function updateFeedbackCharCount() {
    const len = feedbackMessage.value.length;
    feedbackCharCount.textContent = `${len} / 1000`;
    feedbackCharCount.classList.toggle("near-limit", len >= 900);
  }

  function setFeedbackStep(step) {
    feedbackStep = step;
    const isConfirm = step === "confirm";
    feedbackComposeStep.hidden = isConfirm;
    feedbackComposeActions.hidden = isConfirm;
    feedbackConfirmStep.hidden = !isConfirm;
    feedbackConfirmActions.hidden = !isConfirm;
  }

  function resetFeedbackView() {
    feedbackSending = false;
    feedbackForm.reset();
    feedbackPreviewCategory.textContent = "";
    feedbackPreviewMessage.textContent = "";
    feedbackSubmit.disabled = false;
    feedbackSubmit.textContent = "Onayla ve gönder";
    feedbackBack.disabled = false;
    setError(feedbackError, "");
    updateFeedbackCharCount();
    setFeedbackStep("compose");
  }

  async function closeModal({ force = false } = {}) {
    if (!backdrop.classList.contains("open")) return false;
    if (!force) {
      if (isHomeworkFormDirty()) {
        const result = await openConfirmDialog({
          title: "Kaydedilmemiş ödevi kapat",
          message: "Kaydedilmemiş değişiklikler silinecek.",
          detail: "Bu pencereyi kapatmak ödev formundaki değişiklikleri kaldırır.",
          confirmLabel: "Değişiklikleri sil ve kapat",
          danger: true
        });
        if (!result.confirmed) return false;
      }
      if (isFeedbackFormDirty()) {
        const result = await openConfirmDialog({
          title: "Geri bildirimi kapat",
          message: "Yazdığın geri bildirim gönderilmeden silinecek.",
          confirmLabel: "Geri bildirimi sil ve kapat",
          danger: true
        });
        if (!result.confirmed) return false;
      }
    }
    const shouldSignOutPendingLink = Boolean(
      !manualAuthFlow && pendingGoogleLinkEmail && currentUser && !isEditor()
    );
    const pendingTempUid = shouldSignOutPendingLink ? currentUser.uid : null;
    homeworkRequestToken += 1;
    feedbackRequestToken += 1;
    backdrop.classList.remove("open");
    backdrop.setAttribute("aria-hidden", "true");
    pendingAfterLogin = null;
    resetGoogleLinkState();
    loginForm.reset();
    editingHomeworkId = null;
    homeworkFormInitial = null;
    unsubscribeAdminListeners();
    resetFeedbackView();
    if (lastTriggerEl && document.body.contains(lastTriggerEl) && !lastTriggerEl.closest("[hidden]")) {
      lastTriggerEl.focus();
    }
    if (shouldSignOutPendingLink) {
      manualAuthFlow = true;
      signOut(auth)
        .then(() => {
          if (currentUser && currentUser.uid === pendingTempUid) {
            unsubscribeEditorRole();
            currentUser = null;
            resetUserRoleState();
            updateAuthUI();
          }
        })
        .catch((error) => {
          console.error("Bağlantı akışı kapatılırken oturum kapatılamadı.", error);
          setServiceNotice("Geçici oturum kapatılamadı. Sayfayı yenileyip tekrar dene.", "auth");
        })
        .finally(() => {
          manualAuthFlow = false;
        });
    }
    return true;
  }

  function openFeedbackModal() {
    feedbackRequestToken += 1;
    resetFeedbackView();
    showModalContainer("feedback", {
      title: "Geri bildirim gönder",
      subtitle: "Kategorini seçip durumu kısaca anlat."
    });
    if (feedbackAppCheckInitError) {
      setError(feedbackError, "Geri bildirim güvenlik doğrulaması başlatılamadı. Sayfayı yenile veya başka bir ağ dene.");
    }
    feedbackCategory.focus();
  }

  function trapFocus(event) {
    if (event.key !== "Tab") return;
    if (confirmBackdrop.classList.contains("open")) {
      const focusables = Array.from(
        confirmDialog.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])')
      ).filter((el) => el.offsetParent !== null);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
      return;
    }
    if (!backdrop.classList.contains("open")) return;
    const focusables = Array.from(
      modalDialog.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')
    ).filter((el) => el.offsetParent !== null);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  /* ==================== KOLAY TARİH SEÇİMİ ==================== */
  function syncDateControls() {
    refreshToday();
    const startVal = homeworkStart.value;
    const isSingle = singleDayToggle.checked;

    homeworkEndWrap.hidden = isSingle;
    dateRangeFields.classList.toggle("single", isSingle);
    homeworkStartLabel.textContent = isSingle ? "Teslim tarihi" : "Başlangıç tarihi";

    if (isSingle && startVal) homeworkEnd.value = startVal;

    const endVal = isSingle ? startVal : homeworkEnd.value;
    dateDurationPill.textContent = startVal && endVal && endVal < startVal
      ? "Tarihleri kontrol et"
      : formatDurationLabel(startVal, endVal);
  }

  function applyQuickDate(kind) {
    refreshToday();
    let targetStart = new Date(today);
    let targetEnd = new Date(today);
    let makeSingle = true;

    if (kind === "tomorrow") {
      targetStart = addDays(today, 1);
      targetEnd = targetStart;
    } else if (kind === "friday") {
      const day = today.getDay(); // 0 Paz .. 5 Cum
      const diff = (5 - day + 7) % 7;
      targetStart = addDays(today, diff);
      targetEnd = targetStart;
    } else if (kind === "monday") {
      const day = today.getDay();
      const diff = (1 - day + 7) % 7 || 7;
      targetStart = addDays(today, diff);
      targetEnd = targetStart;
    } else if (kind === "plus7") {
      targetStart = isValidDate(homeworkStart.value) ? parseDate(homeworkStart.value) : new Date(today);
      targetEnd = addDays(targetStart, 6);
      makeSingle = false;
    }

    singleDayToggle.checked = makeSingle;
    homeworkStart.value = dateKey(targetStart);
    homeworkEnd.value = dateKey(targetEnd);
    syncDateControls();
  }

  /* ==================== ÖDEV EKLEME / DÜZENLEME ==================== */
  function openHomeworkModal(editItem = null) {
    homeworkRequestToken += 1;
    homeworkSubmit.disabled = false;
    if (!editItem && !isAdmin() && !hasValidAssignedClass()) {
      showToast("Ödev eklemek için yöneticiden bir sınıf ataması bekleniyor.");
      return;
    }
    if (editItem && !canManageHomework(editItem)) {
      showToast("Yalnızca kendi eklediğin ödevleri düzenleyebilirsin.");
      return;
    }
    editingHomeworkId = editItem ? editItem.id : null;
    setError(formError, "");
    refreshToday();

    if (editItem) {
      showModalContainer("homework", {
        title: "Ödevi düzenle",
        subtitle: `${editItem.grade}-${editItem.section} sınıfındaki ödev düzenleniyor`
      });
      homeworkGrade.value = editItem.grade;
      homeworkSection.value = editItem.section;
      homeworkSubject.value = editItem.subject;
      homeworkDescription.value = editItem.description;
      homeworkStart.value = editItem.start;
      homeworkEnd.value = editItem.end;
      singleDayToggle.checked = editItem.start === editItem.end;
      keepOpenRow.hidden = true;
      homeworkSubmit.textContent = "Değişiklikleri kaydet";
      homeworkGrade.disabled = !isAdmin();
      homeworkSection.disabled = !isAdmin();
      if (!isAdmin()) {
        homeworkGrade.value = userAssignedGrade;
        homeworkSection.value = userAssignedSection;
      }
    } else {
      const onOwnPanel = currentScreen === "panel" && canAddHomeworkToClass(selectedGrade, selectedSection);
      showModalContainer("homework", {
        title: "Yeni ödev ekle",
        subtitle: !isAdmin()
          ? `Yalnızca atandığın ${assignedClassLabel()} sınıfına ödev ekleyebilirsin`
          : (onOwnPanel
            ? `Varsayılan olarak ${selectedGrade}-${selectedSection} sınıfı seçili`
            : "İstediğin sınıf ve şubeyi aşağıdan seçebilirsin")
      });
      homeworkGrade.disabled = !isAdmin();
      homeworkSection.disabled = !isAdmin();
      homeworkGrade.value = !isAdmin()
        ? userAssignedGrade
        : (onOwnPanel ? selectedGrade : "");
      homeworkSection.value = !isAdmin()
        ? userAssignedSection
        : (onOwnPanel ? selectedSection : "");
      homeworkSubject.value = "";
      homeworkDescription.value = "";
      const selectedKey = currentScreen === "panel" ? dateKey(selectedDate) : dateKey(today);
      const defaultKey = selectedKey < dateKey(today) ? dateKey(today) : selectedKey;
      homeworkStart.value = defaultKey;
      homeworkEnd.value = defaultKey;
      singleDayToggle.checked = true;
      keepOpenRow.hidden = false;
      homeworkSubmit.textContent = "Ödevi kaydet";
    }

    syncDateControls();
    saveHomeworkFormBaseline();
    homeworkSubject.focus();
  }

  function saveHomeworkFormBaseline() {
    homeworkFormInitial = [
      homeworkGrade.value,
      homeworkSection.value,
      homeworkSubject.value,
      homeworkStart.value,
      homeworkEnd.value,
      homeworkDescription.value,
      singleDayToggle.checked
    ];
  }

  function requestHomeworkEntry() {
    if (!authReady) {
      showToast("Giriş durumu kontrol ediliyor, lütfen bekle.");
      return;
    }
    if (!isEditor()) {
      openLoginModal("homework");
      return;
    }
    if (!isAdmin() && !hasValidAssignedClass()) {
      showToast("Ödev eklemek için yöneticiden bir sınıf ataması bekleniyor.");
      return;
    }
    openHomeworkModal();
  }

  async function deleteHomework(id, buttonEl) {
    const item = homework.find((h) => h.id === id);
    if (!item || !canManageHomework(item)) {
      showToast("Yalnızca kendi eklediğin ödevleri silebilirsin.");
      return;
    }
    const confirmation = await openConfirmDialog({
      title: "Ödevi sil",
      message: "Bu ödev silinecek ve geri alınamayacak.",
      detail: `${item.subject} • ${item.grade}-${item.section}`,
      confirmLabel: "Ödevi sil",
      danger: true
    });
    if (!confirmation.confirmed) return;

    if (buttonEl) buttonEl.disabled = true;
    try {
      await deleteDoc(doc(db, "homework", id));
      showToast("Ödev silindi.");
    } catch (error) {
      console.error("Ödev silinemedi.", error);
      showToast(error.code === "permission-denied"
        ? "Bu ödevi silme iznin yok."
        : error.code === "not-found"
          ? "Ödev zaten silinmiş."
          : String(error.code || "").startsWith("app-check/")
            ? "Güvenlik doğrulaması başarısız. Başka bir ağ deneyip tekrar dene."
            : "Ödev silinemedi. Bağlantını kontrol edip tekrar dene.");
      if (buttonEl) buttonEl.disabled = false;
    }
  }

  /* ==================== KİMLİK DOĞRULAMA & DAVET KABULÜ ==================== */
  function openLoginModal(afterAction = null) {
    pendingAfterLogin = afterAction;
    loginForm.reset();
    setError(loginError, "");
    setError(loginInfo, "");
    showModalContainer("login", {
      title: "Editör / Yönetici girişi",
      subtitle: "Ödev eklemek ve düzenlemek için yetkili hesabınla giriş yap."
    });
    googleLoginBtn.focus();
  }

  function resetGoogleLinkState() {
    pendingGoogleLinkEmail = null;
    pendingGoogleCredential = null;
    googleLoginBtn.hidden = false;
    googleLoginLabel.textContent = "Google ile giriş yap";
    $("cancel-google-link").hidden = true;
  }

  function unsubscribeEditorRole() {
    editorRoleToken += 1;
    if (editorRoleUnsubscribe) {
      editorRoleUnsubscribe();
      editorRoleUnsubscribe = null;
    }
  }

  function subscribeEditorRole(user) {
    unsubscribeEditorRole();
    const token = editorRoleToken;
    editorRoleUnsubscribe = onSnapshot(doc(db, "editors", user.uid), async (snapshot) => {
      if (token !== editorRoleToken || !currentUser || currentUser.uid !== user.uid) return;
      if (!snapshot.exists()) {
        currentUser = null;
        resetUserRoleState();
        authReady = true;
        loginForm.reset();
        updateAuthUI();
        closeModal({ force: true });
        showToast("Editör yetkin kaldırıldı.");
        try {
          await signOut(auth);
        } catch (error) {
          console.error("Yetkisi kaldırılan kullanıcı oturumdan çıkarılamadı.", error);
          setServiceNotice("Yetki kaldırıldı ancak oturum kapatılamadı. Sayfayı yenileyip tekrar dene.");
        }
        return;
      }

      const data = snapshot.data() || {};
      const previousGrade = userAssignedGrade;
      const previousSection = userAssignedSection;
      const previousRole = userRole;
      const extracted = extractRoleAndClass(data);
      const changed = previousRole !== extracted.role ||
        previousGrade !== extracted.grade ||
        previousSection !== extracted.section;
      userRole = extracted.role;
      userAssignedGrade = extracted.grade;
      userAssignedSection = extracted.section;
      if (changed && backdrop.classList.contains("open") && !homeworkForm.hidden) {
        closeModal({ force: true });
        showToast("Yetkin veya sınıf ataman güncellendi.");
        return;
      }
      updateAuthUI();
      if (!isAdmin() && !adminView.hidden) closeModal({ force: true });
    }, (error) => {
      if (token !== editorRoleToken) return;
      console.error("Canlı yetki durumu okunamadı.", error);
      setServiceNotice("Yetki durumu güncellenemedi. Bağlantını kontrol edip sayfayı yenile.");
    });
  }

  async function resolveEditorRole(user) {
    const editorRef = doc(db, "editors", user.uid);
    const editorSnap = await getDoc(editorRef);
    if (editorSnap.exists()) {
      const data = editorSnap.data() || {};
      const { role, grade, section } = extractRoleAndClass(data);
      return { role, grade, section, claimedInvite: false };
    }

    const email = normalizeEmail(user.email);
    if (!email) {
      return { role: null, reason: "no-email" };
    }

    if (!user.emailVerified) {
      return { role: null, reason: "unverified" };
    }

    // Doğrulanmış e-posta için bekleyen davet var mı kontrol et
    const inviteRef = doc(db, "editorInvites", email);
    const inviteSnap = await getDoc(inviteRef);
    if (!inviteSnap.exists()) {
      return { role: null, reason: "not-invited" };
    }

    const inviteData = inviteSnap.data() || {};
    const assignedRole = inviteData.role === "admin" ? "admin" : "editor";
    if (assignedRole === "editor" &&
      (!grades.includes(inviteData.grade) || !sections.includes(inviteData.section))) {
      return { role: null, reason: "invite-missing-class" };
    }
    const editorPayload = {
      email,
      role: assignedRole,
      joinedAt: serverTimestamp()
    };
    if (assignedRole === "editor") {
      editorPayload.grade = inviteData.grade;
      editorPayload.section = inviteData.section;
    }
    if (user.displayName) editorPayload.displayName = String(user.displayName).slice(0, 100);
    if (typeof inviteData.note === "string" && inviteData.note.trim()) {
      editorPayload.note = inviteData.note.trim().slice(0, 80);
    }
    if (typeof inviteData.invitedBy === "string") {
      editorPayload.invitedBy = inviteData.invitedBy;
    }

    const batch = writeBatch(db);
    batch.set(editorRef, editorPayload);
    batch.delete(inviteRef);
    await batch.commit();

    return {
      role: assignedRole,
      grade: assignedRole === "editor" ? inviteData.grade : null,
      section: assignedRole === "editor" ? inviteData.section : null,
      claimedInvite: true
    };
  }

  async function handleInteractiveSignIn(signInFn) {
    setError(loginError, "");
    setError(loginInfo, "");
    googleLoginBtn.disabled = true;
    loginSubmit.disabled = true;
    manualAuthFlow = true;

    try {
      const credentials = await signInFn();
      if (pendingGoogleLinkEmail && normalizeEmail(credentials.user.email) !== pendingGoogleLinkEmail) {
        await signOut(auth);
        currentUser = null;
        resetUserRoleState();
        authReady = true;
        loginForm.reset();
        updateAuthUI();
        setError(loginError, `Google ile kullandığın e-posta (${pendingGoogleLinkEmail}) ile giriş yapmalısın.`);
        return;
      }

      const result = await resolveEditorRole(credentials.user);

      if (!result.role) {
        if (result.reason === "unverified" && pendingGoogleLinkEmail) {
          currentUser = credentials.user;
          resetUserRoleState();
          authReady = true;
          loginForm.reset();
          googleLoginLabel.textContent = "Google hesabını doğrula ve bağla";
          googleLoginBtn.hidden = false;
          $("cancel-google-link").hidden = false;
          updateAuthUI();
          setError(loginInfo, "E-posta adresin doğrulanmamış. Aynı e-postaya ait Google hesabını bağla.");
          return;
        }
        await signOut(auth);
        unsubscribeEditorRole();
        currentUser = null;
        resetUserRoleState();
        authReady = true;
        loginForm.reset();
        updateAuthUI();

        if (result.reason === "unverified") {
          setError(loginError, "E-posta adresin doğrulanmamış. Google ile giriş yap veya yöneticiden destek iste.");
        } else {
          if (result.reason === "invite-missing-class") {
            setError(loginError, "Davetine henüz sınıf atanmamış. Yöneticiden davetini güncellemesini iste.");
          } else {
            setError(loginError, "Bu hesap için ödev girme izni yok. Yöneticiden e-postanı editör olarak eklemesini iste.");
          }
        }
        return;
      }

      currentUser = credentials.user;
      userRole = result.role;
      userAssignedGrade = result.grade || null;
      userAssignedSection = result.section || null;
      authReady = true;
      setServiceNotice("", "auth");
      subscribeEditorRole(currentUser);
      loginForm.reset();
      updateAuthUI();

      if (result.claimedInvite) {
        showToast(`Davetin onaylandı! (${userRole === "admin" ? "Yönetici" : (assignedClassLabel() ? `${assignedClassLabel()} Editörü` : "Editör")})`);
      } else {
        showToast(`Hoş geldin (${userRole === "admin" ? "Yönetici" : (assignedClassLabel() ? `${assignedClassLabel()} Editörü` : "Editör")}).`);
      }

      if (pendingGoogleLinkEmail) {
        googleLoginLabel.textContent = "Google hesabını bağla";
        googleLoginBtn.hidden = false;
        $("cancel-google-link").hidden = false;
        setError(loginInfo, "Mevcut hesabına giriş yaptın. Bağlamak için aynı Google hesabıyla düğmeye tıkla.");
        return;
      }

      const nextAction = pendingAfterLogin;
      pendingAfterLogin = null;
      if (nextAction === "admin" && isAdmin()) {
        openAdminModal();
      } else if (nextAction === "homework") {
        if (!isAdmin() && !hasValidAssignedClass()) {
          closeModal();
          showToast("Ödev eklemek için yöneticiden bir sınıf ataması bekleniyor.");
        } else {
          openHomeworkModal();
        }
      } else {
        closeModal();
      }
    } catch (error) {
      console.error("Giriş başarısız.", error);
      loginPassword.value = "";
      // Giriş oldu ama yetki okunamadıysa yarım oturumu kapat
      if (auth.currentUser && !isEditor()) {
        try {
          await signOut(auth);
          currentUser = null;
          resetUserRoleState();
          updateAuthUI();
        } catch (signOutError) {
          console.error("Yarım kalan oturum kapatılamadı.", signOutError);
        }
      }
      if (error.code === "auth/popup-closed-by-user" || error.code === "auth/cancelled-popup-request") {
        setError(loginInfo, "Giriş penceresi kapatıldı.");
      } else if (error.code === "auth/account-exists-with-different-credential") {
        const email = error.customData && error.customData.email;
        const credential = GoogleAuthProvider.credentialFromError(error);
        if (typeof email === "string" && normalizeEmail(email) && credential) {
          pendingGoogleLinkEmail = normalizeEmail(email);
          pendingGoogleCredential = credential;
          googleLoginBtn.hidden = true;
          $("cancel-google-link").hidden = false;
          setError(loginInfo, `${email} zaten e-posta/şifre hesabına bağlı. Önce aynı e-posta ve şifreyle giriş yap.`);
        } else {
          setError(loginError, "Bu Google e-postası başka bir giriş yöntemiyle kayıtlı. Mevcut hesabınla giriş yapman gerekiyor.");
        }
      } else if (error.code === "auth/popup-blocked") {
        setError(loginError, "Tarayıcı açılır pencereyi engelledi. İzin verip tekrar dene.");
      } else if (error.code === "auth/operation-not-allowed") {
        setError(loginError, "Bu giriş yöntemi şu an kullanılamıyor.");
      } else if (error.code === "auth/unauthorized-domain") {
        setError(loginError, "Bu adresten giriş yapılamıyor.");
      } else if (["auth/invalid-credential", "auth/user-not-found", "auth/wrong-password"].includes(error.code)) {
        setError(loginError, "E-posta veya şifre hatalı.");
      } else if (error.code === "permission-denied") {
        setError(loginError, "Yetki bilgileri okunamadı. Biraz sonra tekrar dene.");
      } else {
        setError(loginError, "Giriş yapılamadı. Bağlantını kontrol edip tekrar dene.");
      }
    } finally {
      manualAuthFlow = false;
      googleLoginBtn.disabled = false;
      loginSubmit.disabled = false;
    }
  }

  async function handleGoogleAccountLink() {
    if (!currentUser || !pendingGoogleLinkEmail) return;
    if (!pendingGoogleCredential) {
      setError(loginError, "Google doğrulama bilgisinin süresi dolmuş. Google ile giriş işlemini yeniden başlat.");
      return;
    }
    if (normalizeEmail(currentUser.email) !== pendingGoogleLinkEmail) {
      setError(loginError, "Önce aynı e-posta/şifre hesabıyla giriş yap.");
      return;
    }

    setError(loginError, "");
    setError(loginInfo, "");
    googleLoginBtn.disabled = true;
    manualAuthFlow = true;

    const expectedEmail = pendingGoogleLinkEmail;
    const accountToLink = currentUser;
    try {
      if (!currentUser || currentUser.uid !== accountToLink.uid || pendingGoogleLinkEmail !== expectedEmail) {
        setError(loginInfo, "Hesap bağlantısı iptal edildi.");
        return;
      }

      const linked = await linkWithCredential(accountToLink, pendingGoogleCredential);
      currentUser = linked.user;
      await reload(currentUser);
      await currentUser.getIdToken(true);

      const roleResult = await resolveEditorRole(currentUser);
      if (!roleResult.role) {
        await signOut(auth);
        unsubscribeEditorRole();
        currentUser = null;
        resetUserRoleState();
        authReady = true;
        updateAuthUI();
        resetGoogleLinkState();
        setError(loginError, roleResult.reason === "unverified"
          ? "Google hesabı bağlandı ancak e-posta doğrulanmadı. E-posta doğrulama bağlantısını kontrol et."
          : roleResult.reason === "invite-missing-class"
            ? "Davetine henüz sınıf atanmamış. Yöneticiden davetini güncellemesini iste."
            : "Hesap yetkisi doğrulanamadı. Yöneticiden destek al.");
        return;
      }

      userRole = roleResult.role;
      userAssignedGrade = roleResult.grade || null;
      userAssignedSection = roleResult.section || null;
      authReady = true;
      setServiceNotice("", "auth");
      subscribeEditorRole(currentUser);
      updateAuthUI();
      resetGoogleLinkState();
      showToast("Google hesabı mevcut hesabına bağlandı.");

      const nextAction = pendingAfterLogin;
      pendingAfterLogin = null;
      if (nextAction === "admin" && isAdmin()) {
        openAdminModal();
      } else if (nextAction === "homework") {
        if (!isAdmin() && !hasValidAssignedClass()) {
          closeModal();
          showToast("Ödev eklemek için yöneticiden bir sınıf ataması bekleniyor.");
        } else {
          openHomeworkModal();
        }
      } else {
        closeModal();
      }
    } catch (error) {
      console.error("Google hesabı bağlanamadı.", error);
      if (error.code === "auth/invalid-credential") {
        resetGoogleLinkState();
        setError(loginError, "Google doğrulama bilgisinin süresi dolmuş. Google ile giriş işlemini yeniden başlat.");
      } else if (error.code === "auth/operation-not-allowed") {
        setError(loginError, "Google ile giriş şu an kullanılamıyor.");
      } else if (error.code === "auth/credential-already-in-use" || error.code === "auth/provider-already-linked") {
        setError(loginError, "Bu Google hesabı başka bir hesaba bağlı. Yönetici desteği al.");
      } else {
        setError(loginError, "Google hesabı bağlanamadı. Bağlantını kontrol edip tekrar dene.");
      }
    } finally {
      manualAuthFlow = false;
      googleLoginBtn.disabled = false;
    }
  }

  /* ==================== YÖNETİCİ PANELİ ==================== */
  function unsubscribeAdminListeners() {
    if (adminEditorsUnsub) {
      adminEditorsUnsub();
      adminEditorsUnsub = null;
    }
    if (adminInvitesUnsub) {
      adminInvitesUnsub();
      adminInvitesUnsub = null;
    }
    if (adminFeedbackUnsub) {
      adminFeedbackUnsub();
      adminFeedbackUnsub = null;
    }
  }

  function openAdminModal() {
    if (!isAdmin()) {
      showToast("Bu bölüm sadece yöneticiler içindir.");
      return;
    }
    setError(adminError, "");
    adminEditors = [];
    adminInvites = [];
    adminFeedback = [];
    adminEditorsLoaded = false;
    adminInvitesLoaded = false;
    adminFeedbackLoaded = false;
    adminEditorsLoadError = false;
    adminInvitesLoadError = false;
    adminFeedbackLoadError = false;
    inviteSubmit.disabled = true;
    showModalContainer("admin", {
      title: "Editör Yönetimi",
      wide: true
    });
    switchAdminTab(adminTab);
    subscribeAdminLists();
    inviteEmail.focus();
  }

  function switchAdminTab(tab) {
    adminTab = tab;
    const showEditors = tab === "editors";
    const showInvites = tab === "invites";
    adminTabEditors.classList.toggle("active", showEditors);
    adminTabEditors.setAttribute("aria-selected", String(showEditors));
    adminTabInvites.classList.toggle("active", showInvites);
    adminTabInvites.setAttribute("aria-selected", String(showInvites));
    adminTabFeedback.classList.toggle("active", tab === "feedback");
    adminTabFeedback.setAttribute("aria-selected", String(tab === "feedback"));
    adminEditorsList.hidden = !showEditors;
    adminInvitesList.hidden = !showInvites;
    adminFeedbackList.hidden = tab !== "feedback";
  }

  function syncInviteSubmitState() {
    inviteSubmit.disabled = !(
      adminEditorsLoaded &&
      adminInvitesLoaded &&
      !adminEditorsLoadError &&
      !adminInvitesLoadError
    );
  }

  function subscribeAdminLists() {
    unsubscribeAdminListeners();
    adminEditorsList.innerHTML = `<div class="empty-state"><strong>Editörler yükleniyor...</strong></div>`;
    adminInvitesList.innerHTML = `<div class="empty-state"><strong>Davetler yükleniyor...</strong></div>`;
    adminFeedbackList.innerHTML = `<div class="empty-state"><strong>Geri bildirimler yükleniyor...</strong></div>`;
    adminEditorsUnsub = onSnapshot(collection(db, "editors"), (snapshot) => {
      adminEditorsLoaded = true;
      adminEditorsLoadError = false;
      adminEditors = snapshot.docs
        .map((snap) => ({ id: snap.id, ...snap.data() }))
        .sort((a, b) => {
          const roleOrder = (r) => (r === "admin" ? 0 : 1);
          if (roleOrder(a.role) !== roleOrder(b.role)) return roleOrder(a.role) - roleOrder(b.role);
          return String(a.email || a.id).localeCompare(String(b.email || b.id), "tr-TR");
        });
      renderAdminLists();
      if (!adminEditorsLoadError && !adminInvitesLoadError && !adminFeedbackLoadError) {
        setError(adminError, "");
      }
      syncInviteSubmitState();
    }, (error) => {
      console.error("Editör listesi okunamadı.", error);
      adminEditorsLoadError = true;
      renderAdminLists();
      syncInviteSubmitState();
      setError(adminError, "Editör listesi yüklenemedi. Sayfayı yenile.");
    });

    adminInvitesUnsub = onSnapshot(collection(db, "editorInvites"), (snapshot) => {
      adminInvitesLoaded = true;
      adminInvitesLoadError = false;
      adminInvites = snapshot.docs
        .map((snap) => ({ id: snap.id, ...snap.data() }))
        .sort((a, b) => String(a.email || a.id).localeCompare(String(b.email || b.id), "tr-TR"));
      renderAdminLists();
      if (!adminEditorsLoadError && !adminInvitesLoadError && !adminFeedbackLoadError) {
        setError(adminError, "");
      }
      syncInviteSubmitState();
    }, (error) => {
      console.error("Davet listesi okunamadı.", error);
      adminInvitesLoadError = true;
      renderAdminLists();
      syncInviteSubmitState();
      setError(adminError, "Bekleyen davetler yüklenemedi.");
    });

    const feedbackQuery = query(collection(db, "feedback"), orderBy("createdAt", "desc"), limit(100));
    adminFeedbackUnsub = onSnapshot(feedbackQuery, (snapshot) => {
      adminFeedbackLoaded = true;
      adminFeedbackLoadError = false;
      adminFeedback = snapshot.docs.map((snap) => ({ id: snap.id, ...snap.data() }));
      renderAdminLists();
      if (!adminEditorsLoadError && !adminInvitesLoadError && !adminFeedbackLoadError) {
        setError(adminError, "");
      }
    }, (error) => {
      console.error("Geri bildirimler okunamadı.", error);
      adminFeedbackLoadError = true;
      renderAdminLists();
      setError(adminError, "Geri bildirimler yüklenemedi. Yalnızca yöneticiler okuyabilir.");
    });
  }

  function renderAdminLists() {
    adminTabEditors.textContent = `Aktif Editörler (${adminEditors.length})`;
    adminTabInvites.textContent = `Bekleyen Davetler (${adminInvites.length})`;
    adminTabFeedback.textContent = `Geri Bildirimler (${adminFeedback.length})`;

    if (!adminEditorsLoaded) {
      adminEditorsList.innerHTML = adminEditorsLoadError
        ? `<div class="empty-state"><strong>Editörler yüklenemedi</strong></div>`
        : `<div class="empty-state"><strong>Editörler yükleniyor...</strong></div>`;
    } else if (!adminEditors.length) {
      adminEditorsList.innerHTML = `<div class="empty-state"><strong>Kayıtlı editör yok</strong></div>`;
    } else {
      adminEditorsList.innerHTML = adminEditors.map((member) => {
        const isSelf = currentUser && member.id === currentUser.uid;
        const role = member.role === "admin" ? "admin" : "editor";
        const label = member.email || member.displayName || `UID: ${member.id}`;
        const subParts = [];
        if (member.displayName && member.email) subParts.push(member.displayName);
        if (member.note) subParts.push(member.note);
        if (!member.email && !member.displayName) subParts.push(`UID: ${member.id}`);
        if (role === "editor") {
          subParts.push(grades.includes(member.grade) && sections.includes(member.section)
            ? `${member.grade}-${member.section} sınıfı`
            : "Sınıf atanmadı");
        }

        const controls = isSelf
          ? `<span class="self-tag">Sen (${role === "admin" ? "Yönetici" : "Editör"})</span>`
          : `
            <select data-change-editor-role="${escapeHtml(member.id)}" aria-label="${escapeHtml(label)} yetki seviyesi">
              <option value="editor"${role === "editor" ? " selected" : ""}>Editör</option>
              <option value="admin"${role === "admin" ? " selected" : ""}>Yönetici</option>
            </select>
            ${role === "editor" ? `
              <select data-member-grade="${escapeHtml(member.id)}" data-current-value="${escapeHtml(member.grade || "")}" aria-label="${escapeHtml(label)} sınıf düzeyi">
                <option value="">Sınıf</option>
                ${grades.map((grade) => `<option value="${grade}"${member.grade === grade ? " selected" : ""}>${grade}. sınıf</option>`).join("")}
              </select>
              <select data-member-section="${escapeHtml(member.id)}" data-current-value="${escapeHtml(member.section || "")}" aria-label="${escapeHtml(label)} şube">
                <option value="">Şube</option>
                ${sections.map((section) => `<option value="${section}"${member.section === section ? " selected" : ""}>${section} Şubesi</option>`).join("")}
              </select>
            ` : ""}
            <button type="button" class="danger-btn" data-remove-editor="${escapeHtml(member.id)}">Kaldır</button>
          `;

        return `
          <div class="member-row">
            <div class="member-info">
              <div class="member-email">${escapeHtml(label)}</div>
              ${subParts.length ? `<div class="member-sub">${escapeHtml(subParts.join(" • "))}</div>` : ""}
            </div>
            <div class="member-controls">${controls}</div>
          </div>
        `;
      }).join("");

      adminEditorsList.querySelectorAll("[data-change-editor-role]").forEach((sel) => {
        sel.addEventListener("change", async () => {
          const uid = sel.dataset.changeEditorRole;
          const member = adminEditors.find((item) => item.id === uid);
          const label = member ? (member.email || member.displayName || uid) : uid;
          const previousRole = member && member.role === "admin" ? "admin" : "editor";
          const nextRole = sel.value === "admin" ? "admin" : "editor";
          const confirmation = await openConfirmDialog({
            title: "Editör yetkisini değiştir",
            message: nextRole === "admin"
              ? "Bu kişiye tam yönetici yetkisi verilecek."
              : "Bu kişi editör rolüne alınacak ve bir sınıf atanacak.",
            detail: `${label} • ${nextRole === "admin" ? "Yönetici" : "Editör"}`,
            confirmLabel: nextRole === "admin" ? "Yönetici yap" : "Editör yap",
            danger: nextRole === "admin",
            classSelection: nextRole === "editor"
              ? { grade: member && member.grade, section: member && member.section }
              : null,
            onConfirm: async ({ grade, section }) => {
              const payload = { role: nextRole };
              if (nextRole === "admin") {
                payload.grade = deleteField();
                payload.section = deleteField();
              } else {
                payload.grade = grade;
                payload.section = section;
              }
              await updateDoc(doc(db, "editors", uid), payload);
              setError(adminError, "");
              showToast("Yetki güncellendi.");
            }
          });
          if (!confirmation.confirmed) {
            sel.value = previousRole;
          }
        });
      });

      ["data-member-grade", "data-member-section"].forEach((attribute) => {
        adminEditorsList.querySelectorAll(`[${attribute}]`).forEach((select) => {
          select.addEventListener("change", async () => {
            const row = select.closest(".member-row");
            const uid = select.getAttribute(attribute);
            const member = adminEditors.find((item) => item.id === uid);
            const label = member ? (member.email || member.displayName || uid) : uid;
            const grade = row.querySelector("[data-member-grade]").value;
            const section = row.querySelector("[data-member-section]").value;
            if (!grades.includes(grade) || !sections.includes(section)) {
              setError(adminError, "Sınıf atamasını tamamlamak için hem sınıf düzeyini hem şubeyi seç.");
              return;
            }
            const confirmation = await openConfirmDialog({
              title: "Editör sınıfını değiştir",
              message: "Editörün yeni sınıf ataması onaylanacak.",
              detail: `${label} • ${grade}-${section}`,
              confirmLabel: "Sınıf atamasını kaydet",
              danger: false,
              onConfirm: async () => {
                await updateDoc(doc(db, "editors", uid), { grade, section });
                row.querySelector("[data-member-grade]").dataset.currentValue = grade;
                row.querySelector("[data-member-section]").dataset.currentValue = section;
                setError(adminError, "");
                showToast("Sınıf ataması güncellendi.");
              }
            });
            if (!confirmation.confirmed) {
              const gradeSelect = row.querySelector("[data-member-grade]");
              const sectionSelect = row.querySelector("[data-member-section]");
              gradeSelect.value = gradeSelect.dataset.currentValue || "";
              sectionSelect.value = sectionSelect.dataset.currentValue || "";
            }
          });
        });
      });

      adminEditorsList.querySelectorAll("[data-remove-editor]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const uid = btn.dataset.removeEditor;
          const target = adminEditors.find((m) => m.id === uid);
          const name = target ? (target.email || target.displayName || uid) : uid;
          const confirmation = await openConfirmDialog({
            title: "Editörü kaldır",
            message: "Bu kişi aktif editör listesinden kaldırılacak.",
            detail: name,
            confirmLabel: "Editörü kaldır",
            danger: true,
            onConfirm: async () => {
              await deleteDoc(doc(db, "editors", uid));
              setError(adminError, "");
              showToast("Editör kaldırıldı.");
            }
          });
          if (!confirmation.confirmed) return;
        });
      });
    }

    if (!adminInvitesLoaded) {
      adminInvitesList.innerHTML = adminInvitesLoadError
        ? `<div class="empty-state"><strong>Davetler yüklenemedi</strong></div>`
        : `<div class="empty-state"><strong>Davetler yükleniyor...</strong></div>`;
    } else if (!adminInvites.length) {
      adminInvitesList.innerHTML = `<div class="empty-state"><strong>Bekleyen davet yok</strong><span>Yukarıdaki formdan e-posta ile yeni editör veya yönetici ekleyebilirsin.</span></div>`;
    } else {
      adminInvitesList.innerHTML = adminInvites.map((invite) => {
        const role = invite.role === "admin" ? "admin" : "editor";
        const classInfo = role === "editor"
          ? (grades.includes(invite.grade) && sections.includes(invite.section)
            ? `${invite.grade}-${invite.section} sınıfı`
            : "Sınıf atanmadı")
          : "";
        return `
          <div class="member-row">
            <div class="member-info">
              <div class="member-email">${escapeHtml(invite.email || invite.id)}</div>
              <div class="member-sub">${invite.note ? escapeHtml(invite.note) + " • " : ""}${escapeHtml(classInfo)}${classInfo ? " • " : ""}İlk giriş bekleniyor</div>
            </div>
            <div class="member-controls">
              <select data-change-invite-role="${escapeHtml(invite.id)}" aria-label="${escapeHtml(invite.email || invite.id)} davet yetkisi">
                <option value="editor"${role === "editor" ? " selected" : ""}>Editör</option>
                <option value="admin"${role === "admin" ? " selected" : ""}>Yönetici</option>
              </select>
              ${role === "editor" ? `
                <select data-invite-grade="${escapeHtml(invite.id)}" data-current-value="${escapeHtml(invite.grade || "")}" aria-label="${escapeHtml(invite.email || invite.id)} sınıf düzeyi">
                  <option value="">Sınıf</option>
                  ${grades.map((grade) => `<option value="${grade}"${invite.grade === grade ? " selected" : ""}>${grade}. sınıf</option>`).join("")}
                </select>
                <select data-invite-section="${escapeHtml(invite.id)}" data-current-value="${escapeHtml(invite.section || "")}" aria-label="${escapeHtml(invite.email || invite.id)} şube">
                  <option value="">Şube</option>
                  ${sections.map((section) => `<option value="${section}"${invite.section === section ? " selected" : ""}>${section} Şubesi</option>`).join("")}
                </select>
              ` : ""}
              <button type="button" class="danger-btn" data-remove-invite="${escapeHtml(invite.id)}">İptal</button>
            </div>
          </div>
        `;
      }).join("");

      adminInvitesList.querySelectorAll("[data-change-invite-role]").forEach((sel) => {
        sel.addEventListener("change", async () => {
          const id = sel.dataset.changeInviteRole;
          const existing = adminInvites.find((inv) => inv.id === id);
          if (!existing || !currentUser) return;
          const label = existing.email || existing.id;
          const previousRole = existing.role === "admin" ? "admin" : "editor";
          const nextRole = sel.value === "admin" ? "admin" : "editor";
          const confirmation = await openConfirmDialog({
            title: "Davet yetkisini değiştir",
            message: nextRole === "admin"
              ? "Bu davete tam yönetici yetkisi verilecek."
              : "Bu davet editör rolüne alınacak ve bir sınıf atanacak.",
            detail: `${label} • ${nextRole === "admin" ? "Yönetici" : "Editör"}`,
            confirmLabel: nextRole === "admin" ? "Yönetici yap" : "Editör yap",
            danger: nextRole === "admin",
            classSelection: nextRole === "editor"
              ? { grade: existing.grade, section: existing.section }
              : null,
            onConfirm: async ({ grade, section }) => {
              const payload = { role: nextRole };
              if (nextRole === "admin") {
                payload.grade = deleteField();
                payload.section = deleteField();
              } else {
                payload.grade = grade;
                payload.section = section;
              }
              await updateDoc(doc(db, "editorInvites", id), payload);
              setError(adminError, "");
              showToast("Davet yetkisi güncellendi.");
            }
          });
          if (!confirmation.confirmed) {
            sel.value = previousRole;
          }
        });
      });

      ["data-invite-grade", "data-invite-section"].forEach((attribute) => {
        adminInvitesList.querySelectorAll(`[${attribute}]`).forEach((select) => {
          select.addEventListener("change", async () => {
            const row = select.closest(".member-row");
            const id = select.getAttribute(attribute);
            const invite = adminInvites.find((item) => item.id === id);
            const label = invite ? (invite.email || invite.id) : id;
            const grade = row.querySelector("[data-invite-grade]").value;
            const section = row.querySelector("[data-invite-section]").value;
            if (!grades.includes(grade) || !sections.includes(section)) {
              setError(adminError, "Sınıf atamasını tamamlamak için hem sınıf düzeyini hem şubeyi seç.");
              return;
            }
            const confirmation = await openConfirmDialog({
              title: "Davet sınıfını değiştir",
              message: "Bekleyen davetin yeni sınıf ataması onaylanacak.",
              detail: `${label} • ${grade}-${section}`,
              confirmLabel: "Sınıf atamasını kaydet",
              danger: false,
              onConfirm: async () => {
                await updateDoc(doc(db, "editorInvites", id), { grade, section });
                row.querySelector("[data-invite-grade]").dataset.currentValue = grade;
                row.querySelector("[data-invite-section]").dataset.currentValue = section;
                setError(adminError, "");
                showToast("Davet sınıf ataması güncellendi.");
              }
            });
            if (!confirmation.confirmed) {
              const gradeSelect = row.querySelector("[data-invite-grade]");
              const sectionSelect = row.querySelector("[data-invite-section]");
              gradeSelect.value = gradeSelect.dataset.currentValue || "";
              sectionSelect.value = sectionSelect.dataset.currentValue || "";
            }
          });
        });
      });

      adminInvitesList.querySelectorAll("[data-remove-invite]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const id = btn.dataset.removeInvite;
          const invite = adminInvites.find((item) => item.id === id);
          const label = invite ? (invite.email || invite.id) : id;
          await openConfirmDialog({
            title: "Bekleyen daveti iptal et",
            message: "Bu davet silinecek ve artık kullanılamayacak.",
            detail: label,
            confirmLabel: "Daveti iptal et",
            danger: true,
            onConfirm: async () => {
              await deleteDoc(doc(db, "editorInvites", id));
              setError(adminError, "");
              showToast("Davet iptal edildi.");
            }
          });
        });
      });
    }

    if (!adminFeedbackLoaded) {
      adminFeedbackList.innerHTML = adminFeedbackLoadError
        ? `<div class="empty-state"><strong>Geri bildirimler yüklenemedi</strong></div>`
        : `<div class="empty-state"><strong>Geri bildirimler yükleniyor...</strong></div>`;
    } else if (!adminFeedback.length) {
      adminFeedbackList.innerHTML = `<div class="empty-state"><strong>Henüz geri bildirim yok</strong></div>`;
    } else {
      adminFeedbackList.innerHTML = adminFeedback.map((item) => {
        const createdAt = getTimestampMs(item.createdAt);
        const createdDate = createdAt !== Number.MAX_SAFE_INTEGER ? new Date(createdAt) : null;
        const dateLabel = createdDate && Number.isFinite(createdDate.getTime())
          ? createdDate.toLocaleString("tr-TR")
          : "";
        return `
          <article class="member-row feedback-row">
            <div class="member-info">
              <div class="member-email">${escapeHtml(feedbackCategoryLabels[item.category] || "Geri bildirim")}</div>
              <p class="feedback-message">${escapeHtml(item.message)}</p>
              ${dateLabel ? `<div class="member-sub">${escapeHtml(dateLabel)}</div>` : ""}
            </div>
          </article>
        `;
      }).join("");
    }
  }

  /* ==================== OLAY BAĞLANTILARI ==================== */
  function bindEvents() {
    $("brand-home").addEventListener("click", () => navigateTo("#"));
    inviteRole.addEventListener("change", syncInviteRoleFields);
    navClassesBtn.addEventListener("click", () => navigateTo("#siniflar"));
    $("switch-class-btn").addEventListener("click", () => navigateTo("#siniflar"));
    $("view-homework").addEventListener("click", () => navigateTo("#siniflar"));
    $("send-feedback").addEventListener("click", openFeedbackModal);
    $("enter-homework").addEventListener("click", requestHomeworkEntry);
    $("open-modal").addEventListener("click", requestHomeworkEntry);
    $("agenda-add-btn").addEventListener("click", () => openHomeworkModal());
    openAdminBtn.addEventListener("click", openAdminModal);
    signInBtn.addEventListener("click", () => openLoginModal());

    classGradeSelect.addEventListener("change", () => {
      const grade = classGradeSelect.value;
      classSectionSelect.replaceChildren(new Option("Şube seç", ""));
      classSectionSelect.disabled = !grades.includes(grade);
      if (!classSectionSelect.disabled) {
        sections.forEach((section) => {
          classSectionSelect.add(new Option(section + " Şubesi", section));
        });
      }
      updateClassPicker();
    });
    classSectionSelect.addEventListener("change", updateClassPicker);
    classPickerForm.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!classPickerForm.reportValidity()) return;

      const grade = classGradeSelect.value;
      const section = classSectionSelect.value;
      if (grades.includes(grade) && sections.includes(section)) {
        navigateTo(`#sinif/${grade}-${section}`);
      }
    });

    $("copy-class-link").addEventListener("click", async () => {
      if (window.location.protocol === "file:") {
        showToast("Paylaşılabilir bağlantı için siteyi yayımlanmış adresinden aç.");
        return;
      }
      const url = `${window.location.origin}${window.location.pathname}#sinif/${selectedGrade}-${selectedSection}`;
      try {
        await navigator.clipboard.writeText(url);
        showToast(`${selectedGrade}-${selectedSection} bağlantısı kopyalandı.`);
      } catch {
        openConfirmDialog({
          title: "Bağlantıyı kopyala",
          message: "Bağlantı otomatik kopyalanamadı.",
          detail: url,
          confirmLabel: "Kapat",
          danger: false
        });
      }
    });

    $("tab-calendar").addEventListener("click", () => {
      panelView = "calendar";
      renderPanel();
    });
    $("tab-list").addEventListener("click", () => {
      panelView = "list";
      renderPanel();
    });
    $("toggle-past-btn").addEventListener("click", () => {
      showPastHomework = !showPastHomework;
      renderPanel();
    });

    $("prev-month").addEventListener("click", () => {
      shownMonth = new Date(shownMonth.getFullYear(), shownMonth.getMonth() - 1, 1);
      renderCalendar();
    });
    $("next-month").addEventListener("click", () => {
      shownMonth = new Date(shownMonth.getFullYear(), shownMonth.getMonth() + 1, 1);
      renderCalendar();
    });
    $("today-btn").addEventListener("click", () => {
      refreshToday();
      selectedDate = new Date(today);
      shownMonth = new Date(today.getFullYear(), today.getMonth(), 1);
      renderPanel();
    });

    // Modal kontrolleri
    $("close-modal").addEventListener("click", () => closeModal());
    $("cancel-modal").addEventListener("click", () => closeModal());
    $("cancel-feedback").addEventListener("click", () => closeModal());
    $("cancel-login").addEventListener("click", () => closeModal());
    $("cancel-google-link").addEventListener("click", async () => {
      resetGoogleLinkState();
      loginForm.reset();
      setError(loginError, "");
      setError(loginInfo, "");
      if (currentUser && !isEditor()) {
        manualAuthFlow = true;
        try {
          await signOut(auth);
          unsubscribeEditorRole();
          currentUser = null;
          resetUserRoleState();
          updateAuthUI();
        } catch (error) {
          console.error("Bağlantı akışı iptal edilirken oturum kapatılamadı.", error);
          setError(loginError, "İşlem iptal edildi ancak oturum kapatılamadı. Tekrar dene.");
        } finally {
          manualAuthFlow = false;
        }
      }
    });
    $("close-admin-btn").addEventListener("click", () => closeModal());
    confirmCancel.addEventListener("click", () => {
      if (!confirmBusy) closeConfirmDialog({ confirmed: false });
    });
    confirmBackdrop.addEventListener("click", (event) => {
      if (event.target === confirmBackdrop && !confirmBusy) {
        closeConfirmDialog({ confirmed: false });
      }
    });
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) closeModal();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && confirmBackdrop.classList.contains("open")) {
        if (!confirmBusy) closeConfirmDialog({ confirmed: false });
        event.preventDefault();
        return;
      }
      if (event.key === "Escape" && backdrop.classList.contains("open")) closeModal();
      trapFocus(event);
    });
    window.addEventListener("beforeunload", (event) => {
      if (!isHomeworkFormDirty() && !isFeedbackFormDirty()) return;
      event.preventDefault();
      event.returnValue = "";
    });
    const handleDayRollover = () => {
      if (refreshToday() && currentScreen === "panel") {
        subscribeClassHomework(selectedGrade, selectedSection);
        renderPanel();
      }
    };
    window.setInterval(handleDayRollover, 60_000);
    window.addEventListener("focus", handleDayRollover);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) handleDayRollover();
    });
    for (const [tab, other] of [
      [$("tab-calendar"), $("tab-list")]
    ]) {
      tab.addEventListener("keydown", (event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const target = event.key === "Home" ? tab.parentElement.firstElementChild
          : event.key === "End" ? tab.parentElement.lastElementChild
            : other;
        target.focus();
        target.click();
      });
    }
    const adminTabs = [adminTabEditors, adminTabInvites, adminTabFeedback];
    adminTabs.forEach((tab, index) => {
      tab.addEventListener("keydown", (event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const nextIndex = event.key === "Home" ? 0
          : event.key === "End" ? adminTabs.length - 1
            : (index + (event.key === "ArrowRight" ? 1 : -1) + adminTabs.length) % adminTabs.length;
        adminTabs[nextIndex].focus();
        adminTabs[nextIndex].click();
      });
    });

    // Tarih yardımcıları
    singleDayToggle.addEventListener("change", syncDateControls);
    homeworkStart.addEventListener("change", syncDateControls);
    homeworkEnd.addEventListener("change", syncDateControls);
    document.querySelectorAll("[data-quick-date]").forEach((btn) => {
      btn.addEventListener("click", () => applyQuickDate(btn.dataset.quickDate));
    });

    // Çıkış
    signOutBtn.addEventListener("click", async () => {
      try {
        await signOut(auth);
        showToast("Çıkış yapıldı.");
      } catch (error) {
        console.error("Çıkış yapılamadı.", error);
        showToast("Çıkış yapılamadı. Tekrar dene.");
      }
    });

    // Google ve E-posta/Şifre girişi
    googleLoginBtn.addEventListener("click", () => {
      if (pendingGoogleLinkEmail) {
        handleGoogleAccountLink();
      } else {
        handleInteractiveSignIn(() => signInWithPopup(auth, googleProvider));
      }
    });
    loginForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const email = loginEmail.value.trim();
      const password = loginPassword.value;
      handleInteractiveSignIn(() => signInWithEmailAndPassword(auth, email, password));
    });

    async function submitFeedback() {
      if (feedbackStep !== "confirm" || feedbackSending) return;
      setError(feedbackError, "");
      const category = feedbackCategory.value;
      const message = feedbackMessage.value.trim();
      if (!["bug", "idea", "usability", "other"].includes(category) ||
        !message || message.length > 1000) {
        setFeedbackStep("compose");
        modalTitle.textContent = "Geri bildirim gönder";
        modalSubtitle.textContent = "Kategorini seçip durumu kısaca anlat.";
        modalSubtitle.hidden = false;
        setError(feedbackError, "Bir kategori seçip en fazla 1000 karakterlik bir mesaj yaz.");
        return;
      }
      if (feedbackAppCheckInitError) {
        setError(feedbackError, "Geri bildirim güvenlik doğrulaması başlatılamadı. Sayfayı yenile veya başka bir ağ dene.");
        return;
      }

      feedbackSending = true;
      feedbackSubmit.disabled = true;
      feedbackBack.disabled = true;
      feedbackSubmit.textContent = "Gönderiliyor...";
      const requestToken = ++feedbackRequestToken;

      try {
        let anonymousUser = feedbackAuth.currentUser;
        if (!anonymousUser) {
          const credential = await signInAnonymously(feedbackAuth);
          anonymousUser = credential.user;
        }
        if (!anonymousUser.isAnonymous) {
          throw new Error("feedback-auth-not-anonymous");
        }

        const feedbackRef = doc(collection(feedbackDb, "feedback"));
        const userLimitRef = doc(feedbackDb, "feedbackLimits", `user_${anonymousUser.uid}`);
        const hourlyLimitRef = doc(feedbackDb, "feedbackLimits", "hourly_global");
        const dailyLimitRef = doc(feedbackDb, "feedbackLimits", "daily_global");
        const now = new Date();
        const turkeyDay = new Date(now.getTime() + 3 * 60 * 60 * 1000)
          .toISOString().slice(0, 10);
        const turkeyHour = (now.getUTCHours() + 3) % 24;
        const hourlyMaximum = turkeyHour < 6 ? 10 : 20;

        await runTransaction(feedbackDb, async (transaction) => {
          const [userSnapshot, hourlySnapshot, dailySnapshot] = await Promise.all([
            transaction.get(userLimitRef),
            transaction.get(hourlyLimitRef),
            transaction.get(dailyLimitRef)
          ]);
          const nextCount = (snapshot, period) => {
            const data = snapshot.exists() ? snapshot.data() : null;
            const samePeriod = data && Object.entries(period)
              .every(([field, value]) => data[field] === value);
            return samePeriod ? data.count + 1 : 1;
          };
          const userCount = nextCount(userSnapshot, { day: turkeyDay });
          const hourlyCount = nextCount(hourlySnapshot, { date: turkeyDay, hour: turkeyHour });
          const dailyCount = nextCount(dailySnapshot, { day: turkeyDay });

          if (userCount > 2) throw new Error("feedback-user-limit-exceeded");
          if (hourlyCount > hourlyMaximum || dailyCount > 100) {
            throw new Error("feedback-global-limit-exceeded");
          }

          transaction.set(feedbackRef, {
            category,
            message,
            createdAt: serverTimestamp()
          });
          transaction.set(userLimitRef, {
            count: userCount,
            day: turkeyDay,
            feedbackId: feedbackRef.id
          });
          transaction.set(hourlyLimitRef, {
            count: hourlyCount,
            date: turkeyDay,
            hour: turkeyHour,
            feedbackId: feedbackRef.id
          });
          transaction.set(dailyLimitRef, {
            count: dailyCount,
            day: turkeyDay,
            feedbackId: feedbackRef.id
          });
        });

        if (requestToken !== feedbackRequestToken) {
          showToast("Geri bildirimin gönderildi. Teşekkürler!");
          return;
        }
        closeModal({ force: true });
        showToast("Geri bildirimin gönderildi. Teşekkürler!");
      } catch (error) {
        console.error("Geri bildirim gönderilemedi.", error);
        if (requestToken !== feedbackRequestToken) return;
        if (error.message === "feedback-user-limit-exceeded") {
          setError(feedbackError, "Günlük geri bildirim sınırına (2) ulaştın. Yarın tekrar deneyebilirsin.");
        } else if (error.message === "feedback-global-limit-exceeded") {
          setError(feedbackError, "Şu anda çok fazla geri bildirim geldiği için geçici olarak yeni gönderim alınamıyor. Biraz sonra tekrar dene.");
        } else if (error.code === "permission-denied") {
          setError(feedbackError, "Geri bildirim doğrulanamadı. Cihazının tarih ve saatini otomatik ayarlayıp tekrar dene.");
        } else if (error.code === "auth/operation-not-allowed") {
          setError(feedbackError, "Geri bildirim şu an gönderilemiyor.");
        } else if (String(error.code || "").startsWith("app-check/")) {
          setError(feedbackError, "Güvenlik doğrulaması başarısız. Başka bir ağ deneyip tekrar dene.");
        } else {
          setError(feedbackError, "Geri bildirim gönderilemedi. Bağlantını kontrol edip tekrar dene.");
        }
      } finally {
        if (requestToken === feedbackRequestToken) {
          feedbackSending = false;
          feedbackSubmit.disabled = false;
          feedbackBack.disabled = false;
          feedbackSubmit.textContent = "Onayla ve gönder";
        }
      }
    }

    feedbackMessage.addEventListener("input", updateFeedbackCharCount);

    feedbackForm.addEventListener("submit", (event) => {
      event.preventDefault();
      if (feedbackStep !== "compose" || feedbackSending) return;
      setError(feedbackError, "");

      const category = feedbackCategory.value;
      const message = feedbackMessage.value.trim();
      if (!["bug", "idea", "usability", "other"].includes(category) ||
        !message || message.length > 1000) {
        setError(feedbackError, "Bir kategori seçip en fazla 1000 karakterlik bir mesaj yaz.");
        if (!["bug", "idea", "usability", "other"].includes(category)) {
          feedbackCategory.focus();
        } else {
          feedbackMessage.focus();
        }
        return;
      }

      feedbackPreviewCategory.textContent = feedbackCategoryLabels[category];
      feedbackPreviewMessage.textContent = message;
      setFeedbackStep("confirm");
      modalTitle.textContent = "Geri bildirimi onayla";
      modalSubtitle.textContent = "Göndermeden önce yazdıklarını son kez kontrol et.";
      modalSubtitle.hidden = false;
      feedbackBack.focus();
    });

    feedbackBack.addEventListener("click", () => {
      if (feedbackSending) return;
      setError(feedbackError, "");
      setFeedbackStep("compose");
      modalTitle.textContent = "Geri bildirim gönder";
      modalSubtitle.textContent = "Kategorini seçip durumu kısaca anlat.";
      modalSubtitle.hidden = false;
      feedbackMessage.focus();
    });

    feedbackSubmit.addEventListener("click", submitFeedback);

    // Ödev kaydetme / güncelleme
    homeworkForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      setError(formError, "");
      refreshToday();

      let grade = homeworkGrade.value;
      let section = homeworkSection.value;
      if (!isAdmin()) {
        if (!hasValidAssignedClass()) {
          setError(formError, "Hesabına henüz sınıf atanmamış.");
          return;
        }
        grade = userAssignedGrade;
        section = userAssignedSection;
      }
      const subject = homeworkSubject.value.trim();
      const description = homeworkDescription.value.trim();
      const start = homeworkStart.value;
      const end = singleDayToggle.checked ? start : homeworkEnd.value;

      if (!grades.includes(grade) || !sections.includes(section) || !subject || !description) {
        setError(formError, "Lütfen tüm alanları eksiksiz doldur.");
        return;
      }
      if (subject.length > 50) {
        setError(formError, "Ders adı en fazla 50 karakter olabilir.");
        return;
      }
      if (description.length > 500) {
        setError(formError, "Ödev açıklaması en fazla 500 karakter olabilir.");
        return;
      }
      if (!isValidDate(start) || !isValidDate(end)) {
        setError(formError, "Geçerli bir tarih seç. Ödev tarihleri 2000-2100 arasında olmalı.");
        return;
      }
      if (!editingHomeworkId && start < dateKey(today)) {
        setError(formError, "Yeni ödevler için geçmiş bir başlangıç tarihi seçilemez.");
        return;
      }
      if (end < start) {
        setError(formError, "Son teslim tarihi başlangıç tarihinden önce olamaz.");
        return;
      }
      if (!currentUser || !isEditor()) {
        setError(formError, "Ödev kaydetmek için editör hesabıyla giriş yap.");
        return;
      }
      if (editingHomeworkId) {
        const targetItem = homework.find((item) => item.id === editingHomeworkId);
        if (!targetItem) {
          setError(formError, "Düzenlediğin ödev artık bulunamıyor; listeyi kontrol et.");
          return;
        }
        if (!isAdmin() && (grade !== targetItem.grade || section !== targetItem.section)) {
          setError(formError, "Editör yalnızca atandığı sınıftaki ödevleri düzenleyebilir.");
          return;
        }
        if (!canManageHomework(targetItem)) {
          setError(formError, "Yalnızca kendi eklediğin ödevleri düzenleyebilirsin.");
          return;
        }
      }

      if (!navigator.onLine) {
        setError(formError, "İnternet bağlantısı yok. Bağlanınca tekrar dene.");
        return;
      }

      homeworkSubmit.disabled = true;
      const requestToken = homeworkRequestToken;
      const slowSaveTimer = window.setTimeout(() => {
        if (requestToken === homeworkRequestToken) {
          setError(formError, "Kayıt henüz onaylanmadı. İnternet bağlantını kontrol et; tekrar kaydetmeden önce listeye bak.");
        }
      }, 10000);
      try {
        if (editingHomeworkId) {
          await updateDoc(doc(db, "homework", editingHomeworkId), {
            grade,
            section,
            subject,
            description,
            start,
            end,
            updatedBy: currentUser.uid,
            expireAt: computeHomeworkExpireAt(end),
            updatedAt: serverTimestamp()
          });
          if (requestToken !== homeworkRequestToken) {
            showToast("Ödev güncellendi; açık ekran değiştirilmedi.");
            return;
          }
          setError(formError, "");
          showToast("Ödev güncellendi.");
          editingHomeworkId = null;
          closeModal({ force: true });
        } else {
          await addDoc(collection(db, "homework"), {
            grade,
            section,
            subject,
            description,
            start,
            end,
            createdBy: currentUser.uid,
            expireAt: computeHomeworkExpireAt(end),
            createdAt: serverTimestamp()
          });
          if (requestToken !== homeworkRequestToken) {
            showToast("Ödev eklendi; açık ekran değiştirilmedi.");
            return;
          }
          setError(formError, "");
          selectedDate = parseDate(start);
          shownMonth = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);

          if (keepModalOpen.checked) {
            homeworkSubject.value = "";
            homeworkDescription.value = "";
            saveHomeworkFormBaseline();
            homeworkSubject.focus();
            showToast(`${grade}-${section} ödevi eklendi. Sıradakini yazabilirsin.`);
          } else {
            showToast(`${grade}-${section} ödevi eklendi.`);
            closeModal({ force: true });
          }
        }

        if (currentScreen !== "panel" || selectedGrade !== grade || selectedSection !== section) {
          navigateTo(`#sinif/${grade}-${section}`);
        } else {
          renderPanel();
        }
      } catch (error) {
        console.error("Ödev kaydedilemedi.", error);
        if (requestToken === homeworkRequestToken) {
          setError(formError, String(error.code || "").startsWith("app-check/")
            ? "Güvenlik doğrulaması başarısız. Başka bir ağ deneyip tekrar dene."
            : error.code === "permission-denied"
              ? "Bu ödevi kaydetme iznin yok. Yalnızca kendi ödevlerini düzenleyebilirsin."
              : error.code === "not-found"
                ? "Ödev artık bulunamıyor; listeyi yenile."
                : error.code === "unavailable"
                  ? "Kaydedilemedi. İnternet bağlantını kontrol edip tekrar dene."
                  : "Kaydedilemedi. Biraz sonra tekrar dene.");
        }
      } finally {
        window.clearTimeout(slowSaveTimer);
        if (requestToken === homeworkRequestToken) homeworkSubmit.disabled = false;
      }
    });

    // Yönetici paneli sekmeleri & davet formu
    adminTabEditors.addEventListener("click", () => switchAdminTab("editors"));
    adminTabInvites.addEventListener("click", () => switchAdminTab("invites"));
    adminTabFeedback.addEventListener("click", () => switchAdminTab("feedback"));

    inviteForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      setError(adminError, "");
      if (!currentUser || !isAdmin()) return;

      const email = normalizeEmail(inviteEmail.value);
      const role = inviteRole.value === "admin" ? "admin" : "editor";
      const grade = inviteGrade.value;
      const section = inviteSection.value;
      const note = inviteNote.value.trim().slice(0, 80);

      if (role === "editor" && (!grades.includes(grade) || !sections.includes(section))) {
        setError(adminError, "Editör için sınıf düzeyini ve şubeyi seç.");
        return;
      }

      if (!isValidEmail(email)) {
        setError(adminError, "Geçerli bir e-posta adresi gir.");
        return;
      }
      if (adminEditors.some((m) => normalizeEmail(m.email) === email)) {
        setError(adminError, "Bu e-posta zaten aktif editör listesinde.");
        return;
      }
      if (adminInvites.some((invite) => invite.id === email)) {
        setError(adminError, "Bu e-posta için davet zaten var. Yetkisini davetler listesinden değiştirebilirsin.");
        return;
      }

      inviteSubmit.disabled = true;
      try {
        const payload = {
          email,
          role,
          invitedBy: currentUser.uid,
          createdAt: serverTimestamp()
        };
        if (role === "editor") {
          payload.grade = grade;
          payload.section = section;
        }
        if (note) payload.note = note;
        await setDoc(doc(db, "editorInvites", email), payload);
        setError(adminError, "");
        inviteForm.reset();
        syncInviteRoleFields();
        switchAdminTab("invites");
        showToast(`${email} için davet oluşturuldu.`);
      } catch (error) {
        console.error("Davet oluşturulamadı.", error);
        setError(adminError, "Davet oluşturulamadı. Yönetici yetkini kontrol et.");
      } finally {
        syncInviteSubmitState();
      }
    });

    window.addEventListener("hashchange", applyRouteFromHash);
  }

  /* ==================== BAŞLATMA ==================== */
  populateHomeworkSelects();
  populateInviteClassSelects();
  syncInviteRoleFields();
  populateClassPicker();
  bindEvents();
  applyRouteFromHash();

  onAuthStateChanged(auth, async (user) => {
    if (manualAuthFlow) return;
    const previousUid = currentUser && currentUser.uid;
    unsubscribeEditorRole();
    if (previousUid && (!user || previousUid !== user.uid) && backdrop.classList.contains("open")) {
      closeModal({ force: true });
    }
    currentUser = user;
    resetUserRoleState();

    if (!user) {
      authReady = true;
      unsubscribeAdminListeners();
      setServiceNotice("", "auth");
      updateAuthUI();
      return;
    }

    try {
      const result = await resolveEditorRole(user);
      if (!currentUser || currentUser.uid !== user.uid) return;
      userRole = result.role;
      userAssignedGrade = result.grade || null;
      userAssignedSection = result.section || null;
      if (!result.role) {
        await signOut(auth);
        currentUser = null;
        resetUserRoleState();
        if (result.reason === "invite-missing-class") {
          setServiceNotice("Davetine henüz sınıf atanmamış. Yöneticiden davetini güncellemesini iste.", "auth");
        } else if (result.reason === "not-invited" || result.reason === "unverified") {
          setServiceNotice("Bu hesap için editör yetkisi yok. Davetli e-posta adresinle giriş yap.", "auth");
        }
        authReady = true;
        updateAuthUI();
        return;
      }
      setServiceNotice("", "auth");
      subscribeEditorRole(user);
      if (result.claimedInvite) {
        showToast(`Davetin onaylandı (${userRole === "admin" ? "Yönetici" : "Editör"}).`);
      }
    } catch (error) {
      console.error("Yetki durumu kontrol edilemedi.", error);
      setServiceNotice(error.code === "unavailable"
        ? "Yetki durumu okunamadı. İnternet bağlantını kontrol edip sayfayı yenile."
        : "Yetki durumu okunamadı. Biraz sonra tekrar dene.");
    }

    authReady = true;
    updateAuthUI();
  });
}());