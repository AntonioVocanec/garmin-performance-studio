import {mount} from 'svelte';
import DashboardTabs from './DashboardTabs.svelte';
import {isOverviewRunFragment,readOverviewRun} from './overviewRunRoute';
import {zagrebToday} from './api';
import {onRemoteNutritionChange} from './dailyNutritionCache';
import {get} from 'svelte/store';
import {analyseRun,selectedRun} from './selectedRun';
import {captureOnBackground, takeCheckpoint} from './tabResume';
import {changeDate,chosenConcept,useOverviewV1} from '../overview/day';
import {cards,catalog} from '../overview/presentation';
import { nutritionGroups, nutritionGroupFor, nutritionSectionIds } from "./nutritionViews";
import "./overviewDetails.css";

export type ViewId = "overview" | "performance" | "nutrition" | "lab" | "profile";

export function viewIsActive(view: ViewId): boolean {
  return document.querySelector<HTMLElement>("main.shell")?.dataset.activeView === view;
}

// A report opened by the user follows the selected day when its tab becomes visible.
export function onVisibleDate(view: ViewId, changed: () => void, published?: () => void) {
  const input = document.querySelector<HTMLInputElement>("#date")!;
  let previous = input.value;
  const sync = () => {
    if (viewIsActive(view) && previous !== input.value) {
      previous = input.value;
      changed();
    }
  };
  input.addEventListener("change", sync);
  window.addEventListener("dashboard:navigation", sync);
  // A corrected archive on the same day should preserve filters and selection.
  const stop = published && onRemoteNutritionChange(key => {
    if (key === 'source:' + input.value && viewIsActive(view)) published();
  });
  return () => {
    stop?.();
    input.removeEventListener("change", sync);
    window.removeEventListener("dashboard:navigation", sync);
  };
}

/** Mount a secondary component only when its owning tab is requested. */
export function whenDashboardView(view: ViewId, initialize: () => void) {
  function checkView() {
    if (!viewIsActive(view)) return;
    window.removeEventListener("dashboard:navigation", checkView);
    initialize();
  }
  window.addEventListener("dashboard:navigation", checkView);
  checkView();
}

const scrollBehavior = (): ScrollBehavior => window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
  document.querySelector('.quick-nav[data-v1][data-reduce]') ? "instant" : "smooth";

const views: Array<{
  id: ViewId;
  label: string;
  title: string;
  description: string;
  links: Array<{ id: string; label: string; items?: string[] }>;
}> = [
  {
    id: "overview",
    label: "Pregled",
    title: "Pregled dana",
    description: "Oporavak, san i današnji plan na jednom mjestu.",
    links: [
      { id: "overview-today", label: "Danas", items: ["overview-hero"] },
      { id: "activity-goals", label: "Aktivnost" },
      { id: "training-plan", label: "Trening" },
      { id: "health-overview", label: "Oporavak", items: ["health-overview"] },
      { id: "overview-details", label: "Detalji" },
    ],
  },
  {
    id: "performance",
    label: "Trening & Load",
    title: "Trening i izvedba",
    description: "Plan, opterećenje, trendovi i detalji aktivnosti.",
    links: [
      { id: "training-load", label: "Sažetak" },
      { id: "performance-plan", label: "Plan", items: ["plan-and-execution", "training-patterns"] },
      { id: "gear-overview", label: "Oprema" },
      { id: "activity-details", label: "Aktivnosti", items: ["gear-activity-disclosure"] },
      { id: "run-analysis", label: "Analiza trčanja" },
      { id: "training-status", label: "Training Status" },
      { id: "vo2-max", label: "VO₂ Max" },
      { id: "endurance-score", label: "Endurance Score" },
      { id: "running-tolerance", label: "Running Tolerance" },
      { id: "load-focus", label: "Load Focus" },
      { id: "running-economy", label: "Running Economy" },
      { id: "hill-score", label: "Hill Score" },
      { id: "my-performance", label: "Moja izvedba" },
      { id: "running-comparison", label: "Usporedbe" },
      { id: "training-trends", label: "Trendovi", items: ["weekly-plan-disclosure", "performance-trends-disclosure"] },
      { id: "training-readiness", label: "Spremnost" },
      { id: "sleep-analysis", label: "San" },
      { id: "health-status", label: "Health Status" },
      { id: "pulse-ox-acclimation", label: "Pulse Ox" },
      { id: "ecg-exams", label: "ECG očitanja" },
    ],
  },
  {
    id: "nutrition", label: "Prehrana", title: "Prehrana i oporavak",
    description: "Dnevni unos, nutritivni ciljevi i planiranje obroka.",
    links: nutritionGroups.map(({ primary, label }) => ({ id: primary.id, label })),
  },
  {
    id: "lab",
    label: "Laboratorij",
    title: "Laboratorij",
    description: "Spremljeni nalazi i usporedbe rezultata.",
    links: [
      { id: "blood-labs", label: "Nalazi" },
    ],
  },
  {id:"profile",label:"Moj profil",title:"Moj profil",description:"Osobni podaci, tjelesna masa i ciljevi.",links:[{id:"user-profile",label:"Moj profil"}]},
];

const sectionIds: Record<string, string> = {
  "Danas ukratko": "daily-summary",
  "Plan i izvedba": "plan-and-execution",
  "Trčanje i running dynamics": "recent-activity-metrics",
  "Dnevni check-in": "daily-check-in",
  "Osobne trkačke zone": "running-zones",
  "Izvori podataka i dostupnost": "data-sources",
};

const sectionViews: Record<string, ViewId> = {
  "user-profile":"profile",
  ...Object.fromEntries(nutritionSectionIds.map(id => [id, "nutrition" as const])),
  "daily-signals": "overview",
  "health-overview": "overview",
  "health-weekly-trends": "overview",
  "daily-summary": "overview",
  "activity-goals": "overview",
  "training-plan": "overview",
  "weather-summary": "overview",
  "training-weather": "overview",
  "day-movement": "overview",
  "day-runna": "overview",
  "weekly-review": "performance",
  "plan-and-execution": "performance",
  "training-load": "performance",
  "training-patterns": "performance",
  "performance-trends": "performance",
  "garmin-performance-profile": "performance",
  "gear-overview": "performance",
  "activity-details": "performance",
  "recent-activity-metrics": "performance",
  // Keep the original fragment identifiers so saved recovery links open in Overview.
  "sleep-recovery": "overview",
  "body-battery-day": "overview",
  "lab-recovery-panel-baseline": "overview",
  "lab-recovery-panel-sleep": "overview",
  "lab-recovery-panel-recovery": "overview",
  "lab-recovery-panel-stress": "overview",
  "lab-measurements": "overview",
  "skin-temperature": "overview",
  "garmin-measurements": "overview",
  "daily-check-in": "overview",
  "running-zones": "overview",
  "data-sources": "overview",
  "correlation-lab": "overview",
  "lab-deep-dive": "overview",
  "journal-sources-disclosure": "overview",
  "measurements-disclosure": "overview",
  "advanced-analytics-disclosure": "overview",
};

for (const view of views) {
  for (const link of view.links) {
    for (const id of [link.id, ...(link.items ?? [])]) sectionViews[id] = view.id;
  }
}
Object.assign(sectionViews, {
  "training-decision": "overview", "performance-timeline": "performance",
  // The merged Training & Load portal keeps useful internal anchors.
  "ps-summary": "performance", "training-load-status": "performance", "training-load-essentials": "performance",
  "training-load-energy": "performance",
  "training-load-form": "performance", "training-load-vo2": "performance", "training-load-analysis": "performance",
  "training-load-zones": "performance", "training-load-volume": "performance", "training-load-ratios": "performance",
  "training-load-trend": "performance", "daily-training-data": "performance", "training-load-context": "performance", "zone-bars": "performance",
  "volume-chart": "performance", "load-ring": "performance",
  "endurance-score-summary": "performance", "running-tolerance-summary": "performance",
  // The original Load Focus links now open the dedicated tool, without a second copy.
  "load-focus-tool": "performance", "load-focus-summary": "performance", "garmin-load-focus-feedback": "performance",
  "lf-tab-focus": "performance", "lf-tab-exercise": "performance", "lf-tab-training": "performance",
  "lf-panel-focus": "performance", "lf-panel-exercise": "performance", "lf-panel-training": "performance",
  "garmin-load-focus-bands": "performance",
  // Old anchors now reveal the one standalone Endurance Score card.
  "endurance-score-date": "performance", "endurance-score-value": "performance",
  "endurance-score-class": "performance", "endurance-score-average": "performance",
  "endurance-score-maximum": "performance", "endurance-score-change": "performance",
  "endurance-score-chart": "performance",
  // Preserve direct links to the original Running Tolerance nodes.
  "running-tolerance-feedback": "performance", "running-tolerance-load": "performance",
  "running-tolerance-usage": "performance", "running-tolerance-fill": "performance",
  "running-tolerance-limit": "performance", "running-tolerance-distance": "performance",
  "running-tolerance-status": "performance", "running-tolerance-chart": "performance",
});
if(useOverviewV1())for(const key of cards)sectionViews[catalog[key][2]]="overview";

export function contentScrollRoot(): HTMLElement {
  return document.getElementById("app-content")!;
}

function sectionId(section: HTMLElement): string {
  if (section.id) return section.id;
  const heading = section.querySelector("h2")?.textContent?.trim()
    ?? section.querySelector("details > summary strong")?.textContent?.trim()
    ?? "";
  const id = sectionIds[heading];
  if (id) section.id = id;
  return id ?? "";
}

function createDisclosureGroup(
  owner: HTMLElement | null | undefined,
  id: string,
  title: string,
  description: string,
  sectionIdsToGroup: string[],
): HTMLDetailsElement | null {
  if (!owner) return null;
  const sections = sectionIdsToGroup
    .map((sectionId) => owner.querySelector<HTMLElement>(`#${CSS.escape(sectionId)}`))
    .filter((section): section is HTMLElement => Boolean(section));
  if (!sections.length) return null;

  const details = document.createElement("details");
  details.className = "section-disclosure";
  details.id = id;
  const summary = document.createElement("summary");
  summary.className = "section-disclosure-summary";
  const heading = document.createElement("span");
  heading.className = "section-disclosure-heading";
  const titleElement = document.createElement("span");
  titleElement.setAttribute("role", "heading");
  titleElement.setAttribute("aria-level", "2");
  titleElement.className = "section-disclosure-title";
  titleElement.textContent = title;
  const descriptionElement = document.createElement("span");
  descriptionElement.className = "section-note";
  descriptionElement.textContent = description;
  heading.append(titleElement, descriptionElement);
  const badge = document.createElement("span");
  badge.className = "badge section-disclosure-state";
  badge.textContent = "Otvori";
  summary.setAttribute("aria-controls", `${id}-content`);
  summary.append(heading, badge);
  const content = document.createElement("div");
  content.className = "section-disclosure-content";
  content.id = `${id}-content`;
  details.append(summary, content);
  sections[0].insertAdjacentElement("beforebegin", details);
  content.append(...sections);
  details.addEventListener("toggle", () => {
    badge.textContent = details.open ? "Sklopi" : "Otvori";
    if (details.open) requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
  });
  return details;
}

export function initializeDashboardViews(): void {
  const main = document.querySelector<HTMLElement>("main.shell");
  const quickNav = main?.querySelector<HTMLElement>(":scope > .quick-nav");
  const quickNavLinks = quickNav?.querySelector<HTMLElement>(".quick-nav-links");
  const topbar = main?.querySelector<HTMLElement>(":scope > .topbar");
  const hero = main?.querySelector<HTMLElement>(":scope > .hero");
  const skinTemperaturePanel = main?.querySelector<HTMLElement>("#skin-temperature");
  if (!main || !quickNav || !quickNavLinks || !topbar || !hero || document.querySelector(".navigation-dock")) return;

  const scrollRoot = contentScrollRoot();
  const tabs = document.createElement("div");
  tabs.className = "dashboard-tabs";
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "Glavni pogledi dashboarda");

  const panels = new Map<ViewId, HTMLElement>();
  const dockTabs = mount(DashboardTabs, {target: tabs, props: {views, onselect: selectTab}});
  for (const [index, view] of views.entries()) {
    const panel = document.createElement("section");
    panel.className = "dashboard-view";
    panel.id = `dashboard-view-${view.id}`;
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", `dashboard-tab-${view.id}`);
    panel.tabIndex = -1;
    panel.hidden = index !== 0;

    if (view.id !== "nutrition" && view.id !== "overview") {
      const heading = document.createElement("header");
      heading.className = "dashboard-view-heading";
      heading.innerHTML = `<div><h2>${view.title}</h2><p>${view.description}</p></div>`;
      panel.append(heading);
    }
    panels.set(view.id, panel);
  }

  const dock = document.createElement("div");
  dock.className = "navigation-dock";
  scrollRoot.after(dock);
  dock.append(quickNav, tabs);
  // Make room for editing when a mobile keyboard reduces the visual viewport.
  const adaptKeyboard = () => {
    const viewport = window.visualViewport;
    const editing = document.activeElement?.matches("textarea,input:not([type=button]),[contenteditable=true]");
    dock.hidden = Boolean(editing && viewport && viewport.scale === 1 &&
      document.documentElement.clientHeight - viewport.height > 100);
    if (dock.hidden && viewport) scrollRoot.parentElement?.style.setProperty("--editing-height", viewport.height + "px");
    else scrollRoot.parentElement?.style.removeProperty("--editing-height");
  };
  window.visualViewport?.addEventListener("resize", adaptKeyboard);
  document.addEventListener("focusin", adaptKeyboard);
  document.addEventListener("focusout", () => requestAnimationFrame(adaptKeyboard));
  const initialSections = Array.from(main.children).filter((element): element is HTMLElement =>
    element instanceof HTMLElement && element.matches(".section"),
  );

  hero.id = "overview-hero";
  panels.get("overview")?.append(hero);
  const knownSectionIds = new Set(Object.keys(sectionViews));
  for (const section of initialSections) {
    const id = sectionId(section);
    if (!knownSectionIds.has(id)) continue;
    panels.get(sectionViews[id])?.append(section);
  }

  const overviewPanel = panels.get("overview")!;
  const v1 = useOverviewV1();
  function initializeOverviewDetails() {
    if (skinTemperaturePanel) overviewPanel.append(skinTemperaturePanel);
    const measurements = overviewPanel.querySelector<HTMLElement>("#garmin-measurements");
    const ecg = measurements?.querySelector<HTMLElement>(".ecg-panel");
    if (measurements && ecg) {
      // Move the existing panel before the overview hides its legacy measurements.
      ecg.id = "ecg-exams";
      panels.get("performance")!.append(ecg);
      measurements.querySelector(".section-note")!.textContent = "Vaganja iz Garmin Connecta";
      measurements.querySelector(".layout-2")?.classList.remove("layout-2");
    }

    if (v1) {
      // These historical analytics were moved here from the performance template.
      panels.get("performance")?.querySelectorAll(".monthly-review-panel, .performance-dynamics, .sport-balance-panel, .hr-zone-comparison-panel")
        .forEach(panel => panel.remove());
      const today = document.createElement('div');
      today.id = today.dataset.navGroup = 'overview-today';
      today.className = 'tool-group';
      overviewPanel.replaceChildren(today);
      return;
    }

    const sleepRecoverySection = overviewPanel.querySelector<HTMLElement>("#sleep-recovery");
    if (sleepRecoverySection && !sleepRecoverySection.querySelector(":scope > .lab-recovery-tabs")) {
      const sleepGrid = sleepRecoverySection.querySelector<HTMLElement>(":scope > .layout-3");
      const sleepDebt = sleepGrid?.children.item(0) as HTMLElement | null;
      const sleepNight = sleepGrid?.children.item(1) as HTMLElement | null;
      const recoverySignals = sleepGrid?.children.item(2) as HTMLElement | null;
      const bodyBattery = sleepRecoverySection.querySelector<HTMLElement>("#body-battery-day");
      const directPanels = Array.from(sleepRecoverySection.children).filter((child): child is HTMLElement => child instanceof HTMLElement && child.matches(".panel"));
      const recoveryTrendPanel = directPanels.find(panel => panel.querySelector("#recovery-chart")) ?? null;
      const personalBaselinePanel = directPanels.find(panel => panel.querySelector("#baseline-hrv")) ?? null;
      const stressHeading = recoveryTrendPanel?.querySelector<HTMLElement>(".stress-trend-heading") ?? null;
      const stressChart = recoveryTrendPanel?.querySelector<HTMLElement>("#stress-trend-chart") ?? null;
      const stressNote = stressChart?.nextElementSibling instanceof HTMLElement ? stressChart.nextElementSibling : null;
      if (sleepGrid && sleepDebt && sleepNight && recoverySignals && bodyBattery && recoveryTrendPanel && personalBaselinePanel && stressHeading && stressChart) {
        const tabDefinitions = [
          { id: "sleep", label: "San", items: [sleepDebt, sleepNight] },
          { id: "recovery", label: "Oporavak", items: [recoverySignals, bodyBattery, recoveryTrendPanel] },
          { id: "stress", label: "Stres", items: [] as HTMLElement[] },
          { id: "baseline", label: "Osobna baza", items: [personalBaselinePanel] },
        ];
        const tabs = document.createElement("div");
        tabs.className = "lab-recovery-tabs";
        tabs.setAttribute("role", "tablist");
        tabs.setAttribute("aria-label", "Podkartice sna i oporavka");
        const content = document.createElement("div");
        content.className = "lab-recovery-content";
        const tabButtons = new Map<string, HTMLButtonElement>();
        const tabPanels = new Map<string, HTMLElement>();
        for (const [index, definition] of tabDefinitions.entries()) {
          const tab = document.createElement("button");
          tab.type = "button";
          tab.id = `lab-recovery-tab-${definition.id}`;
          tab.className = "lab-recovery-tab";
          tab.setAttribute("role", "tab");
          tab.setAttribute("aria-controls", `lab-recovery-panel-${definition.id}`);
          tab.setAttribute("aria-selected", String(index === 0));
          tab.tabIndex = index === 0 ? 0 : -1;
          tab.textContent = definition.label;
          tabs.append(tab);
          tabButtons.set(definition.id, tab);

          const panel = document.createElement("section");
          panel.id = `lab-recovery-panel-${definition.id}`;
          panel.className = "lab-recovery-panel";
          panel.setAttribute("role", "tabpanel");
          panel.setAttribute("aria-labelledby", tab.id);
          panel.tabIndex = 0;
          panel.hidden = index !== 0;
          const grid = document.createElement("div");
          grid.className = "lab-recovery-grid";
          panel.append(grid);
          content.append(panel);
          tabPanels.set(definition.id, grid);
        }
        const stressPanel = tabPanels.get("stress")!;
        const stressCard = document.createElement("article");
        stressCard.className = "panel lab-recovery-wide";
        stressCard.append(stressHeading, stressChart);
        if (stressNote) stressCard.append(stressNote);
        tabPanels.get("sleep")!.append(...tabDefinitions[0].items);
        tabPanels.get("recovery")!.append(...tabDefinitions[1].items);
        stressPanel.append(stressCard);
        tabPanels.get("baseline")!.append(...tabDefinitions[3].items);
        bodyBattery.classList.add("lab-recovery-wide");
        recoveryTrendPanel.classList.add("lab-recovery-wide");
        personalBaselinePanel.classList.add("lab-recovery-wide");
        sleepGrid.remove();
        sleepRecoverySection.querySelector(":scope > .section-head")?.insertAdjacentElement("afterend", tabs);
        tabs.insertAdjacentElement("afterend", content);

        const activateRecoveryTab = (id: string, focus = false) => {
          for (const definition of tabDefinitions) {
            const selected = definition.id === id;
            const button = tabButtons.get(definition.id)!;
            const panel = button.getAttribute("aria-controls");
            button.setAttribute("aria-selected", String(selected));
            button.tabIndex = selected ? 0 : -1;
            const panelElement = tabPanels.get(definition.id)?.parentElement;
            if (panelElement) panelElement.hidden = !selected;
            if (selected && focus) button.focus();
            if (selected && panel) requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
          }
          window.dispatchEvent(new Event("dashboard:lab-panel"));
        };
        tabs.addEventListener("click", event => {
          const button = (event.target as Element).closest<HTMLButtonElement>("[role=tab]");
          if (button) activateRecoveryTab(button.id.replace("lab-recovery-tab-", ""));
        });
        tabs.addEventListener("keydown", event => {
          if (!(event instanceof KeyboardEvent)) return;
          const currentIndex = tabDefinitions.findIndex(item => tabButtons.get(item.id)?.getAttribute("aria-selected") === "true");
          const nextIndex = event.key === "ArrowRight" ? (currentIndex + 1) % tabDefinitions.length
            : event.key === "ArrowLeft" ? (currentIndex + tabDefinitions.length - 1) % tabDefinitions.length
              : event.key === "Home" ? 0 : event.key === "End" ? tabDefinitions.length - 1 : -1;
          if (nextIndex < 0) return;
          event.preventDefault();
          activateRecoveryTab(tabDefinitions[nextIndex].id, true);
        });
      }
    }

    {
      const labDeepDive = document.createElement("section");
      labDeepDive.className = "section lab-deep-dive-section";
      labDeepDive.id = "lab-deep-dive";
      labDeepDive.innerHTML = '<div class="section-head"><h2>Dublje usporedbe i tablice</h2><span class="section-note">Detaljni pregled treninga i njegovih izvora</span></div><div class="lab-analytics-grid"></div>';
      const analyticsGrid = labDeepDive.querySelector<HTMLElement>(".lab-analytics-grid")!;
      const detailedPanels = [
        panels.get("performance")?.querySelector<HTMLElement>(".monthly-review-panel"),
        panels.get("performance")?.querySelector<HTMLElement>(".performance-dynamics"),
        panels.get("performance")?.querySelector<HTMLElement>(".sport-balance-panel"),
        panels.get("performance")?.querySelector<HTMLElement>(".hr-zone-comparison-panel"),
      ].filter((panel): panel is HTMLElement => Boolean(panel));
      detailedPanels.forEach((panel) => analyticsGrid.append(panel));
      if (detailedPanels.length) {
        overviewPanel.append(labDeepDive);
      }
    }

    // Sources already had a disclosure. Reuse its contents and live count within
    // the same layout as the other tools, without adding a third toggle.
    const sources = overviewPanel.querySelector<HTMLElement>("#data-sources");
    const sourceContent = sources?.querySelector<HTMLElement>(".source-content");
    const sourceCount = sources?.querySelector<HTMLElement>("#data-quality");
    if (sources && sourceContent && sourceCount) {
      sourceContent.prepend(sourceCount);
      sources.replaceChildren(sourceContent);
    }

    // Keep each tool in its own disclosure. The daily summary stays compact and
    // opening a single link does not start the other tools' data requests.
    const groups = [
      createDisclosureGroup(overviewPanel, "sleep-disclosure", "San i oporavak",
        "San, Body Battery, stres i osobna baza.", ["sleep-recovery"]),
      createDisclosureGroup(overviewPanel, "journal-sources-disclosure", "Dnevni zapisi i događaji",
        "Osjećaj, umor i kontekst odabranog dana.", ["daily-check-in"]),
      createDisclosureGroup(overviewPanel, "lab-measurements", "Temperatura kože",
        "Noćna odstupanja tijekom 28 dana.", ["skin-temperature"]),
      createDisclosureGroup(overviewPanel, "measurements-disclosure", "Tjelesna mjerenja",
        "Tjelesna masa i povijest vaganja.", ["garmin-measurements"]),
      createDisclosureGroup(overviewPanel, "advanced-analytics-disclosure", "Napredna analitika",
        "Korelacije, usporedbe razdoblja i detaljne tablice.", ["correlation-lab", "lab-deep-dive"]),
      createDisclosureGroup(overviewPanel, "zones-disclosure", "Zone pulsa",
        "Granice zona za trčanje i metoda izračuna.", ["running-zones"]),
      createDisclosureGroup(overviewPanel, "sources-disclosure", "Izvori podataka",
        "Dostupnost mjerenja i vrijeme posljednjeg dohvata.", ["data-sources"]),
    ];
    createDisclosureGroup(overviewPanel, "overview-details", "Detalji i postavke",
      "San, dnevnik, mjerenja, analize, zone i izvori.",
      groups.flatMap(group => group ? [group.id] : []));
  }

  let detailsInitialized = false;
  function initializeDetailViews() {
    if (detailsInitialized) return;
    detailsInitialized = true;
    const performancePanel = panels.get("performance");
    createDisclosureGroup(
      performancePanel,
      "performance-trends-disclosure",
      "Trendovi i forma",
      "Godišnji napredak, Garminove procjene, utrke i osobni rekordi.",
      ["performance-trends", "garmin-performance-profile"],
    );
    createDisclosureGroup(
      performancePanel,
      "weekly-plan-disclosure",
      "Tjedni osvrt",
      "Tjedni volumen, intenzitet i raspodjela trčanja.",
      ["weekly-review"],
    );
    createDisclosureGroup(
      performancePanel,
      "gear-activity-disclosure",
      "Detalji aktivnosti",
      "Odabir treninga, mjerenja i bilješke.",
      ["activity-details"],
    );
    if (performancePanel) {
      const comparison = document.createElement("details");
      comparison.id = "running-comparison";
      comparison.className = "panel analytics-panel";
      comparison.innerHTML = '<summary><strong>Usporedi ponovljena trčanja</strong></summary><div id="run-comparison-root"></div>';
      performancePanel.append(comparison);
    }
    arrangeGroups("performance");
  }

  // Move the existing nodes, keeping mounted components, listeners and local drafts intact.
  function arrangeGroups(viewId: ViewId) {
    const panel = panels.get(viewId)!;
    for (const link of views.find(view => view.id === viewId)!.links) {
      const group = document.createElement("div");
      group.className = "tool-group";
      group.dataset.navGroup = link.id;
      for (const id of link.items ?? [link.id]) {
        const node = panel.querySelector<HTMLElement>('#' + CSS.escape(id));
        if (node) group.append(node);
      }
      if (!group.querySelector('#' + CSS.escape(link.id))) group.id = link.id;
      panel.append(group);
    }
  }
  initializeOverviewDetails();
  if (!v1) arrangeGroups("overview");
  arrangeGroups("lab");
  arrangeGroups("profile");
  const releaseFooter = main.querySelector(":scope > #gps-production-version");
  for (const view of views) {
    const panel = panels.get(view.id);
    if (panel) main.insertBefore(panel, releaseFooter);
  }

  quickNavLinks.replaceChildren();
  const mainLinks=[
    {id:'overview-today',label:'Pregled'}, {id:'day-runna',label:'Trening'},
    {id:'day-week',label:'Tjedan'}, {id:'day-flow',label:'Tijek'}, {id:'day-movement',label:'Ciljevi'}
  ];
  const conceptTargets:Record<string,string> = chosenConcept()
    ? {"training-plan":"day-runna","activity-goals":"day-movement"} : {};
  for (const view of views) {
    const links=v1&&view.id==='overview'?mainLinks:view.links;
    links.forEach(link => {
      const anchor = document.createElement("a");
      anchor.href = '#' + (conceptTargets[link.id] ?? link.id);
      anchor.dataset.dashboardView = view.id;
      anchor.textContent = link.label;
      quickNavLinks.append(anchor);
    });
  }


  if(v1){
    const more=document.createElement('button'),fold=document.createElement('button');
    more.type=fold.type='button';
    more.textContent='Više';
    more.setAttribute('aria-label','Više odjeljaka Pregleda');
    more.className='v1-all';
    fold.className='v1-collapse';
    more.addEventListener('click',()=>window.dispatchEvent(new Event('overview:more')));
    fold.addEventListener('click',()=>window.dispatchEvent(new Event('overview:fold')));
    window.addEventListener('overview:bar',e=>{
      const {hidden,folded,reduce}=(e as CustomEvent).detail;
      quickNav.toggleAttribute('data-folded',folded);
      quickNav.toggleAttribute('data-reduce',reduce);
      fold.setAttribute('aria-expanded',String(!folded));
      fold.setAttribute('aria-label',folded?'Otvori prečace':'Sklopi prečace');
      for(const a of quickNavLinks.querySelectorAll<HTMLAnchorElement>('a[data-dashboard-view=overview]')){
        a.toggleAttribute('data-v1-hidden',hidden.includes(a.hash.slice(1)));
      }
      // Re-inserting an already mounted button clears native keyboard focus.
      if(more.parentElement!==quickNav||fold.parentElement!==quickNav)quickNav.append(more,fold);
    });
  }
  const revealCollapsedTarget = (targetId: string) => {
    const target = document.getElementById(targetId);
    if (!target) return;
    if (v1&&target.dataset.card){
      window.dispatchEvent(new CustomEvent('overview:jump',{detail:{key:target.dataset.card,nav:true}}));
      return;
    }
    const tabPanel = target.closest<HTMLElement>(".lab-recovery-panel");
    if (tabPanel?.hidden) {
      const tabId = tabPanel.getAttribute("aria-labelledby");
      if (tabId) document.getElementById(tabId)?.click();
    }
    let disclosure = target.closest<HTMLDetailsElement>("details");
    while (disclosure) {
      disclosure.open = true;
      disclosure = disclosure.parentElement?.closest<HTMLDetailsElement>("details") ?? null;
    }
    // A link to the baseline opens that panel, not its optional history queries.
    if (tabPanel || targetId==='day-runna') return;
    target.querySelectorAll<HTMLDetailsElement>(":scope > details:not([open])").forEach((nested) => {
      if (!nested.hidden && nested.id !== "daily-training-data") nested.open = true;
    });
  };

  const positions = new Map<ViewId, number>();
  const lastSection = new Map<ViewId, string>();
  let activeView: ViewId = "overview";
  const viewFromHash = (hash: string): ViewId | null => {
    const match = hash.match(/^#view-(overview|performance|nutrition|lab|profile)$/);
    return match ? match[1] as ViewId : null;
  };
  const updateEdges = () => {
    const max = quickNavLinks.scrollWidth - quickNavLinks.clientWidth;
    quickNav.toggleAttribute("data-more-left", quickNavLinks.scrollLeft > 1);
    quickNav.toggleAttribute("data-more-right", quickNavLinks.scrollLeft < max - 1);
  };
  quickNavLinks.addEventListener("scroll", updateEdges, {passive:true});
  let alignFrame = 0;
  const alignQuickNav = () => {
    if (alignFrame) return;
    alignFrame = requestAnimationFrame(() => {
      alignFrame = 0;
      const anchor = quickNavLinks.querySelector<HTMLAnchorElement>('a[aria-current="location"]');
      if (anchor && !anchor.hidden) {
        const bounds = quickNavLinks.getBoundingClientRect(), item = anchor.getBoundingClientRect();
        const offset = item.left < bounds.left ? item.left - bounds.left : Math.max(0, item.right - bounds.right);
        if (Math.abs(offset) > 1) quickNavLinks.scrollBy({left:offset, behavior:"instant"});
      }
      updateEdges();
    });
  };
  // WebKit can deliver a zero size while training moves the shortcuts
  // between hosts. Realign when their contents or visibility change instead.
  new MutationObserver(alignQuickNav).observe(quickNav, {
    childList:true, subtree:true, attributeFilter:["hidden","data-folded","data-v1-hidden"]
  });
  void document.fonts.ready.then(alignQuickNav);
  const setCurrentSection = (targetId: string | null) => {
    const nutritionActive = targetId ? sectionViews[targetId] === "nutrition" : location.hash === "#view-nutrition";
    const view = viewFromHash(location.hash) ?? activeView;
    const first = quickNavLinks.querySelector<HTMLAnchorElement>(`a[data-dashboard-view="${view}"]`);
    const currentId = nutritionActive ? nutritionGroupFor(targetId ?? "").primary.id : (targetId && document.getElementById(targetId)?.closest<HTMLElement>("[data-nav-group]")?.dataset.navGroup) || targetId || first?.hash.slice(1);
    for (const anchor of quickNavLinks.querySelectorAll<HTMLAnchorElement>("a[data-dashboard-view]")) {
      if (currentId && anchor.hash === `#${encodeURIComponent(conceptTargets[currentId] ?? currentId)}`) anchor.setAttribute("aria-current", "location");
      else anchor.removeAttribute("aria-current");
    }
    alignQuickNav();
  };
  window.addEventListener("resize", alignQuickNav);
  const sectionTargets = new Map<ViewId, string[]>();
  for (const view of views) {
    const targets = Array.from(quickNavLinks.querySelectorAll<HTMLAnchorElement>(`a[data-dashboard-view="${view.id}"]`));
    sectionTargets.set(view.id, targets.map(anchor => decodeURIComponent(anchor.hash.slice(1))));
  }
  const writeViewHash = (viewId: ViewId, replace = false) => {
    const hash = lastSection.get(viewId) ?? `#view-${viewId}`;
    if (location.hash === hash) return;
    history[replace ? "replaceState" : "pushState"]({ dashboardView: viewId }, "", hash);
  };
  let anchorObserver: ResizeObserver | MutationObserver | undefined;
  let restoredViewport = false;
  let followingOverviewEnd = false;
  // Only wheel gestures that continue a previously owned end can reclaim it.
  let wheelEndDate: string | null = null;
  let seekWheelEnd = false;
  const stopFollowingAnchor = () => {
    followingOverviewEnd = false; wheelEndDate = null; seekWheelEnd = false;
    anchorObserver?.disconnect(); anchorObserver = undefined;
  };
  const holdOverviewEnd = (panel: HTMLElement) => {
    followingOverviewEnd=true;
    const toEnd=()=>{
      if (followingOverviewEnd && !panel.hidden) scrollRoot.scrollTo({top:scrollRoot.scrollHeight,behavior:"instant"});
    };
    anchorObserver=new ResizeObserver(toEnd);
    anchorObserver.observe(panel);
    // Height-only window changes can resize the reading area without resizing its contents.
    anchorObserver.observe(scrollRoot);
    toEnd();
  };
  const scrollToDashboardTarget = (target: HTMLElement | null, followSection = false) => {
    stopFollowingAnchor();
    if (!target) return;
    target.style.removeProperty("--tool-anchor");
    const destination = () => {
      const isNestedLoadSummary = target.id !== "ps-summary" && Boolean(target.closest("#ps-summary"));
      if (activeView === "performance" && target.closest("[data-nav-group]") && !isNestedLoadSummary && target.id !== "daily-training-data") return 0;
      const offset = 12;
      const notice = target.closest("#overview-details [hidden]")?.previousElementSibling;
      const visibleTarget = notice?.classList.contains("overview-future-note") ? notice : target;
      return Math.max(0, visibleTarget.getBoundingClientRect().top - scrollRoot.getBoundingClientRect().top + scrollRoot.scrollTop - offset);
    };
    let top = destination();
    // At a tool's entry point WebKit can already have followed its fragment.
    // Settle the toolbar immediately so a press and release hit the same control.
    const toolEntry = activeView === 'performance' && top === 0;
    scrollRoot.scrollTo({top, behavior:toolEntry || target.id === "running-comparison" ? "instant" : scrollBehavior()});
    const panel = panels.get(activeView);
    const hash = location.hash;
    if (!panel || !panel.contains(target) || !target.id || (!followSection && hash !== '#' + target.id)) return;
    // Reports above a deep link can grow after the first scroll. Follow only the chosen anchor.
    anchorObserver = new ResizeObserver(() => {
      if (userScrollIntent || panel.hidden || location.hash !== hash) { stopFollowingAnchor(); return; }
      const updated = destination();
      if (Math.abs(updated - top) > 1) {
        top = updated;
        scrollRoot.scrollTo({top, behavior:'instant'});
      }
    });
    anchorObserver.observe(panel);
  };
  window.addEventListener("dashboard:content-updated", () => {
    let targetId = "";
    try { targetId = decodeURIComponent(location.hash.slice(1)); } catch { targetId = location.hash.slice(1); }
    if (!sectionViews[targetId] || userScrollIntent || restoredViewport) return;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (userScrollIntent || location.hash !== "#" + targetId) return;
      revealCollapsedTarget(targetId);
      scrollToDashboardTarget(document.getElementById(targetId));
    }));
  });
  // A handled tablist key owns navigation; its bubbling event must not cancel the
  // next view's deferred viewport restoration as if the reader scrolled that view.
  const handledViewKeys = new WeakSet<KeyboardEvent>();
  let userScrollIntent = false;
  window.addEventListener('dashboard:scroll-analysis', () => {
    userScrollIntent = restoredViewport = false;
    const hash = location.hash;
    requestAnimationFrame(() => {
      if (!userScrollIntent && activeView === 'performance' && location.hash === hash)
        scrollToDashboardTarget(document.getElementById('run-analysis'), true);
    });
  });
  window.addEventListener('dashboard:scroll-activity', () => {
    userScrollIntent = false;
    requestAnimationFrame(() => { if (activeView === 'performance') scrollToDashboardTarget(document.getElementById('activity-details'), true); });
  });
  let scrollFrame = 0;
  let diaryTab: KeyboardEvent | null = null;
  let diaryClaimFrame = 0;
  let diaryRevealFrame = 0;
  let diaryOwner: {button: HTMLButtonElement, hash: string} | null = null;
  const clearDiaryOwner = () => {
    diaryTab = diaryOwner = null;
    cancelAnimationFrame(diaryClaimFrame);
    cancelAnimationFrame(diaryRevealFrame);
    diaryClaimFrame = diaryRevealFrame = 0;
  };
  const noteUserScroll = () => { clearDiaryOwner(); userScrollIntent = true; stopFollowingAnchor(); };
  const alignDiaryOwner = () => {
    const owner = diaryOwner;
    if (!owner || diaryRevealFrame) return;
    diaryRevealFrame = requestAnimationFrame(() => {
      diaryRevealFrame = 0;
      const {button, hash} = owner;
      if (diaryOwner !== owner || activeView !== "nutrition" || location.hash !== hash
          || button !== document.activeElement || !button.matches(":focus-visible, .entry")) return;
      const root = scrollRoot.getBoundingClientRect(), box = button.getBoundingClientRect();
      const top = Math.max(0, root.top);
      const shell = dock.getBoundingClientRect(), centerX = (box.left + box.right) / 2;
      const underDock = shell.height > 0 && shell.top > top && shell.left <= centerX && centerX < shell.right;
      const bottom = Math.min(innerHeight, root.bottom, underDock ? shell.top : Infinity);
      const spare = bottom - top - box.height;
      if (box.height <= 0 || spare < 0) return;
      // Preserve a fully usable target. If its edge is covered, reveal just the missing portion.
      const pad = Math.min(4, spare / 2);
      if (box.bottom > bottom + 0.5) scrollRoot.scrollBy({top:box.bottom-bottom+pad,behavior:"instant"});
      else if (box.top < top - 0.5) scrollRoot.scrollBy({top:box.top-top-pad,behavior:"instant"});
    });
  };
  window.addEventListener("keydown", event => {
    clearDiaryOwner();
    if (activeView !== "nutrition" || !event.isTrusted || event.key !== "Tab"
        || event.altKey || event.ctrlKey || event.metaKey) return;
    diaryTab = event;
    requestAnimationFrame(() => { if (diaryTab === event) diaryTab = null; });
  }, true);
  window.addEventListener("focusin", event => {
    const tab = diaryTab, button = event.target;
    if (!tab || !event.isTrusted || !(button instanceof HTMLButtonElement)
        || !panels.get("nutrition")?.contains(button) || !button.closest(".nutrition-day")
        || button.closest("dialog")) return;
    diaryTab = null;
    const hash = location.hash;
    // Do not read geometry or alter the anchor during the browser's native focus dispatch.
    // Once Tab has completed, keep only the actual still-focused button visible if layout moves it.
    diaryClaimFrame = requestAnimationFrame(() => {
      diaryClaimFrame = 0;
      if (tab.defaultPrevented || activeView !== "nutrition" || location.hash !== hash
          || document.activeElement !== button || !button.matches(":focus-visible")) return;
      noteUserScroll();
      diaryOwner = {button, hash};
      alignDiaryOwner();
    });
  }, true);
  // The dialog returns focus natively without another Tab. Keep only the actual
  // keyboard opener visible after explicit dismissal, using the existing ownership rules.
  panels.get("nutrition")?.addEventListener("nutrition:keyboard-meal-return", event => {
    const button = event.target;
    if (activeView !== "nutrition" || !(button instanceof HTMLButtonElement) ||
        button !== document.activeElement || !button.matches(".nutrition-day .add:focus-visible, .nutrition-day .entry") ||
        document.querySelector("dialog:modal")) return;
    noteUserScroll();
    diaryOwner = {button, hash:location.hash};
    alignDiaryOwner();
  });
  window.addEventListener("focusout", event => {
    if (event.target === diaryOwner?.button) clearDiaryOwner();
  }, true);
  window.addEventListener("blur", clearDiaryOwner);
  window.addEventListener("pointerdown", clearDiaryOwner, {capture:true, passive:true});
  window.addEventListener("resize", alignDiaryOwner);
  // A native reveal or a late layout pass can scroll after focus. Watch only the owned scrollport.
  scrollRoot.addEventListener("scroll", alignDiaryOwner, {passive:true});
  // The old Nutrition deep link must stop following once the user edits its day.
  // Its ResizeObserver can otherwise move a real Profile press before release.
  document.getElementById("date")?.addEventListener("input", event => {
    if (event.isTrusted && activeView === "nutrition") noteUserScroll();
  });
  const diaryButtons = ".nutrition-day button:is(.add,.entry), .nutrition-day .nutrition-toolbar-actions button";
  panels.get("nutrition")?.addEventListener("pointerdown", event => {
    if (event.isTrusted && event.target instanceof Element &&
        event.target.closest(diaryButtons + ", .recipe-chat")) noteUserScroll();
  }, {passive:true});
  // The keyboard may have revealed a card without a wheel or touch gesture.
  // Stop a deferred dashboard reply from pulling a live control out of reach.
  if (v1) overviewPanel.addEventListener("pointerdown", event => {
    if (event.target instanceof Element && event.target.closest("button,a,summary,input,select,textarea")) noteUserScroll();
  }, {passive:true});
  overviewPanel.querySelector("#overview-details")?.addEventListener("click", event => {
    if (event.isTrusted && event.target instanceof Element && event.target.closest("summary,button,input,select,textarea")) noteUserScroll();
  });
  // The graph and date tabs can be in use before deferred dashboard charts finish.
  document.getElementById('training-load')?.addEventListener('pointerdown', noteUserScroll, {passive:true});
  // WebKit can realign the fragment on hover or focus before a click arrives.
  // Keep the native anchor at the reader's position until navigation takes over.
  const rememberToolAnchor = (target: HTMLElement) => {
    const inset = parseFloat(getComputedStyle(scrollRoot).scrollPaddingTop) || 0;
    const offset = target.getBoundingClientRect().top - scrollRoot.getBoundingClientRect().top - inset;
    target.style.setProperty("--tool-anchor", offset + "px");
  };
  const alignToolAnchor = (event: PointerEvent | FocusEvent) => {
    const control = event.target;
    if (!(control instanceof Element) || !control.closest("button,summary,input,label,a.analysis-link")) return;
    const target = control.closest<HTMLElement>(":is(#pulse-ox-acclimation,#training-readiness,#sleep-analysis,#running-comparison,#run-analysis,#activity-details,#hill-score,#nutrition-overview,#day-weather):target");
    if (!target) return;
    // A previous entry's offset must not pull the toolbar out from under a press.
    if (target.id === "nutrition-overview" && !control.closest(diaryButtons)) return;
    if (target.id === "day-weather" && !control.closest(".radar")) return;
    // The FIT metric picker can also move back to the fragment between press and release.
    if (target.id === "activity-details" && !control.closest("#activity-list button.activity-select,#activity-conditions-root a.analysis-link,#activity-trace-metrics button[data-activity-trace-metric]")) return;
    if (event.type === "pointerdown" || target.id === "activity-details") noteUserScroll();
    if (event.type !== "focusin") return rememberToolAnchor(target);
    // Let native Tab navigation finish. WebKit may leave the focused row below the scrollport.
    requestAnimationFrame(() => {
      if (document.activeElement !== control || !control.matches(":focus-visible") || !target.matches(":target")) return;
      const box = control.getBoundingClientRect(), port = scrollRoot.getBoundingClientRect();
      if (box.top < port.top || box.bottom > port.bottom)
        control.scrollIntoView({block:"center", inline:"nearest", behavior:"instant"});
      rememberToolAnchor(target);
    });
  };
  document.getElementById("activity-details")?.addEventListener("focusin", alignToolAnchor);
  // A shortcut scrolls before transferring focus. Give WebKit the new
  // position immediately, before it can restore the old #run-analysis offset.
  const analysis = document.getElementById("run-analysis");
  analysis?.addEventListener("focusin", event => {
    if (!analysis.matches(":target") || !(event.target instanceof Element) || !event.target.closest("#tijek")) return;
    rememberToolAnchor(analysis);
    // Apply the new scroll margin before WebKit finishes the focus event.
    // Deferring this layout lets the native fragment scroll win the first click.
    void analysis.getBoundingClientRect();
  });
  for (const panel of [panels.get("performance"), panels.get("nutrition"), overviewPanel]) {
    panel?.addEventListener("pointerover", alignToolAnchor, {passive:true});
    panel?.addEventListener("pointerdown", alignToolAnchor, {passive:true});
  }
  // A late dashboard refresh must not pull the form away between press and release.
  for (const id of ["activity-list", "activity-conditions-root", "my-performance-root", "run-analysis-root", "run-records-root", "training-status-root", "vo2-max-root", "endurance-score", "running-tolerance", "load-focus", "running-economy-root", "training-readiness-root", "sleep-analysis-root", "hill-score-root", "health-status-root", "pulse-ox-root", "ecg-exams", "blood-labs"]) {
    const report = document.getElementById(id);
    report?.addEventListener("pointerdown", noteUserScroll, {passive:true});
    report?.addEventListener("focusin", noteUserScroll);
  }
  window.addEventListener("dashboard:restore-scroll", noteUserScroll);
  scrollRoot.addEventListener("pointerdown", event => { if (followingOverviewEnd || wheelEndDate !== null || event.target === scrollRoot) noteUserScroll(); }, {passive:true});
  const isTrainingChart = (target: EventTarget | null) => activeView === "performance"
    && target instanceof HTMLCanvasElement && Boolean(target.closest("[_echarts_instance_]"));
  // ECharts' inside-zoom handler can cancel vertical input even with wheel zoom disabled.
  // Reserve vertical input for native scrolling; horizontal chart drags still reach the chart.
  const finishWheelEnd = () => {
    if (!seekWheelEnd || activeView !== "overview" || wheelEndDate === null || wheelEndDate !== readingDay()) return;
    if (Math.abs(scrollRoot.scrollHeight - scrollRoot.clientHeight - scrollRoot.scrollTop) >= 2) return;
    seekWheelEnd = false;
    const panel = panels.get("overview");
    if (panel && !panel.hidden) holdOverviewEnd(panel);
  };
  scrollRoot.addEventListener("scroll", finishWheelEnd, {passive:true});
  scrollRoot.addEventListener("scrollend", () => { finishWheelEnd(); seekWheelEnd = false; }, {passive:true});
  scrollRoot.addEventListener("wheel", event => {
    // Horizontal browsing does not abandon the currently followed vertical reading end.
    if (activeView === "overview" && followingOverviewEnd && !event.ctrlKey && event.deltaX !== 0 && event.deltaY === 0) return;
    const continuation = activeView === "overview" && (followingOverviewEnd || (wheelEndDate !== null && wheelEndDate === readingDay()))
      && !event.ctrlKey && event.deltaY !== 0 && Math.abs(event.deltaY) > Math.abs(event.deltaX);
    noteUserScroll();
    if (continuation) {
      wheelEndDate = readingDay();
      seekWheelEnd = event.deltaY > 0;
      // A downward wheel at the end may not emit scroll; a real return must reach it first.
      finishWheelEnd();
    }
    if (isTrainingChart(event.target) && !event.ctrlKey && Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      event.stopPropagation();
    }
  }, { capture: true, passive: true });
  let chartTouch: {x:number; y:number; vertical?:boolean} | undefined;
  scrollRoot.addEventListener("touchstart", event => {
    const touch = event.touches[0];
    chartTouch = isTrainingChart(event.target) && event.touches.length === 1
      ? {x:touch.clientX, y:touch.clientY} : undefined;
  }, { capture: true, passive: true });
  scrollRoot.addEventListener("touchmove", event => {
    noteUserScroll();
    if (!chartTouch || event.touches.length !== 1) return;
    const touch = event.touches[0];
    const dx = Math.abs(touch.clientX - chartTouch.x), dy = Math.abs(touch.clientY - chartTouch.y);
    if (dx === 0 && dy === 0) return;
    chartTouch.vertical ??= dy > dx;
    if (chartTouch.vertical) event.stopPropagation();
  }, { capture: true, passive: true });
  window.addEventListener("keydown", (event) => {
    if (handledViewKeys.has(event)) return;
    if (activeView === "performance" && event.key === "Tab" && !event.ctrlKey && !event.metaKey && !event.altKey
        && event.target instanceof Node && document.getElementById("training-trends")?.contains(event.target)) noteUserScroll();
    if (v1 && activeView === "overview" && event.key === "Tab" && event.target instanceof Node
        && overviewPanel.contains(event.target) && !event.ctrlKey && !event.metaKey && !event.altKey) noteUserScroll();
    if (followingOverviewEnd || wheelEndDate !== null || ["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "].includes(event.key)) noteUserScroll();
    // Ctrl+End can arrive while the open day report is still mounting.
    // Follow the end of the panel only until the next interaction or view change.
    if (event.key==="End" && event.ctrlKey && event.target===scrollRoot && activeView==="overview") {
      const panel=panels.get(activeView);
      if (!panel) return;
      event.preventDefault();
      holdOverviewEnd(panel);
    }
  });
  scrollRoot.addEventListener("scroll", () => {
    if (!userScrollIntent || scrollFrame || activeView === "nutrition") return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      if (!userScrollIntent) return;
      const panel = panels.get(activeView);
      if (!panel) return;
      const remaining = scrollRoot.scrollHeight - scrollRoot.clientHeight - scrollRoot.scrollTop;
      // Near the end, short collapsed groups cannot all reach the top of the viewport.
      // Advance the reading line through that final viewport as the user scrolls.
      const offset = activeView === "performance" || activeView === "overview"
        ? Math.max(32, scrollRoot.clientHeight - remaining)
        : 32;
      const readingLine = scrollRoot.getBoundingClientRect().top + offset;
      const visibleTargets = (sectionTargets.get(activeView) ?? [])
        .map(id => panel.querySelector<HTMLElement>('[data-nav-group="' + id + '"]'))
        .filter((target): target is HTMLElement => Boolean(target && panel.contains(target) && target.getClientRects().length && (!target.closest("details") || target.closest<HTMLDetailsElement>("details")?.open)));
      if (!visibleTargets.length) return;
      if (activeView==='overview' && panel.dataset.concept) {
        visibleTargets.sort((a,b)=>a.getBoundingClientRect().top-b.getBoundingClientRect().top);
      }
      const atEnd = remaining < 2;
      const current = (atEnd ? visibleTargets.at(-1) : undefined) ?? visibleTargets.filter(target => target.getBoundingClientRect().top <= readingLine).at(-1)
        ?? visibleTargets.reduce((nearest, target) => Math.abs(target.getBoundingClientRect().top - readingLine) < Math.abs(nearest.getBoundingClientRect().top - readingLine) ? target : nearest);
      const section = current.dataset.navGroup ?? current.id;
      lastSection.set(activeView, '#' + section);
      setCurrentSection(section);
    });
  }, { passive: true });
  let overviewEndDay: string | null = null;
  const readingDay = () => document.querySelector<HTMLInputElement>("#date")?.value || null;
  const announceNavigation = (linkedNight = false) => {
    // Only a click on a specific night carries its date. A later return, including
    // through the dock or browser history, opens today before sleep data is read.
    if (activeView === "performance" && location.hash === "#sleep-analysis" && !linkedNight) {
      changeDate(zagrebToday());
    }
    window.dispatchEvent(new CustomEvent("dashboard:navigation", {detail:{view:activeView,hash:location.hash}}));
  };
  const activateView = (viewId: ViewId, scrollToPanel = false, linkedNight = false) => {
    const resumeEnd = scrollToPanel && activeView !== viewId && viewId === "overview" &&
      overviewEndDay !== null && overviewEndDay === readingDay();
    if (activeView === "overview" && activeView !== viewId && main.dataset.activeView) {
      // Only a genuinely scrolled end is semantic; a middle reading keeps its pixel position.
      const max = scrollRoot.scrollHeight - scrollRoot.clientHeight;
      overviewEndDay = max > 1 && (userScrollIntent || followingOverviewEnd) &&
        Math.abs(max - scrollRoot.scrollTop) < 2 ? readingDay() : null;
    }
    restoredViewport = resumeEnd;
    stopFollowingAnchor();
    if (activeView !== viewId && main.dataset.activeView) positions.set(activeView, scrollRoot.scrollTop);
    userScrollIntent = false;
    activeView = viewId;
    quickNav.hidden = viewId === "profile";
    quickNav.toggleAttribute('data-v1',v1&&viewId==='overview');
    if (viewId === "performance") initializeDetailViews();
    dockTabs.select(viewId);
    for (const [id, panel] of panels) {
      if (panel.hidden !== (id !== viewId)) panel.hidden = id !== viewId;
    }
    for (const anchor of quickNavLinks.querySelectorAll<HTMLAnchorElement>("a[data-dashboard-view]")) {
      anchor.hidden = anchor.dataset.dashboardView !== activeView;
    }
    if (scrollToPanel) {
      requestAnimationFrame(() => {
        if (viewId !== activeView || userScrollIntent) return;
        if (resumeEnd && overviewEndDay === readingDay()) {
          const panel=panels.get("overview");
          if (panel) {
            userScrollIntent=true;
            // Keep the prior reading end through reflow; the next real scroll, key,
            // pointer interaction or navigation cancels the existing end observer.
            holdOverviewEnd(panel);
            return;
          }
        }
        const prior = positions.get(viewId);
        if (prior !== undefined) scrollRoot.scrollTo({top: prior, behavior: "instant"});
        else scrollRoot.scrollTo({top:0, behavior:"instant"});
      });
    }
    requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
    main.dataset.activeView = activeView;
    document.body.dataset.ps = activeView;
    announceNavigation(linkedNight);
  };

  function selectTab(viewId: ViewId) {
    if (viewId === "nutrition" && activeView === viewId) {
      lastSection.delete(viewId);
      positions.delete(viewId);
    }
    writeViewHash(viewId);
    activateView(viewId, true);
    setCurrentSection(lastSection.get(viewId)?.slice(1) ?? null);
  }
  // WebKit can lose focus to the body between a main-tab keydown and keyup.
  // Complete only that same navigation gesture; never reclaim focus after another intent.
  let pendingDockKey: {key: string; tab: HTMLButtonElement; hash: string} | null = null;
  const clearDockKey = () => { pendingDockKey = null; };
  window.addEventListener("keydown", clearDockKey, true);
  window.addEventListener("pointerdown", clearDockKey, {capture:true, passive:true});
  window.addEventListener("blur", clearDockKey);
  document.addEventListener("focusin", event => {
    if (pendingDockKey && event.target !== pendingDockKey.tab) clearDockKey();
  }, true);
  // The visibility/layout blur can arrive on either side of keyup. A short
  // release window covers the next paint without making this a focus trap.
  const recoverDockKey = (pending: NonNullable<typeof pendingDockKey>) => {
    if (pendingDockKey !== pending || document.activeElement !== document.body ||
        !document.hasFocus() || document.visibilityState !== "visible" ||
        location.hash !== pending.hash || !pending.tab.isConnected ||
        pending.tab.getAttribute("aria-selected") !== "true" || document.querySelector("dialog:modal")) return;
    clearDockKey();
    pending.tab.focus({preventScroll:true});
  };
  window.addEventListener("wheel", clearDockKey, {capture:true, passive:true});
  document.addEventListener("focusout", event => {
    const owner = pendingDockKey;
    if (owner && event.target === owner.tab && !event.relatedTarget) {
      requestAnimationFrame(() => recoverDockKey(owner));
    }
  }, true);
  window.addEventListener("keyup", event => {
    const owner = pendingDockKey;
    if (!owner || event.key !== owner.key) return;
    recoverDockKey(owner);
    window.setTimeout(() => { if (pendingDockKey === owner) clearDockKey(); }, 250);
  });
  tabs.addEventListener("keydown", (event) => {
    if (!(event instanceof KeyboardEvent)) return;
    // Modified shortcuts, e.g. browser Back/Forward, do not belong to roving tab focus.
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const selectedIndex = views.findIndex((view) => view.id === activeView);
    const nextIndex = event.key === "ArrowRight"
      ? (selectedIndex + 1) % views.length
      : event.key === "ArrowLeft"
        ? (selectedIndex + views.length - 1) % views.length
        : event.key === "Home"
          ? 0
          : event.key === "End"
            ? views.length - 1
            : -1;
    if (nextIndex < 0) return;
    event.preventDefault();
    const next = views[nextIndex];
    const changing = next.id !== activeView;
    if (changing) handledViewKeys.add(event);
    writeViewHash(next.id);
    activateView(next.id, true);
    setCurrentSection(lastSection.get(next.id)?.slice(1) ?? null);
    const tab = tabs.querySelector<HTMLButtonElement>(`#dashboard-tab-${next.id}`);
    tab?.focus();
    if (changing && tab && document.activeElement === tab) pendingDockKey = {key:event.key, tab, hash:location.hash};
  });

  function currentTarget(id: string) {
    if (v1 && id === "day-load") return "training-load";
    if (v1 && id === "day-measurements") return "day-movement";
    if (id === "training-load-trend") return "daily-training-data";
    if (id === "history-window-control") return "performance-timeline";
    if (!v1 || sectionViews[id] !== 'overview' || id === 'overview-today' || cards.some(k => catalog[k][2] === id)) return id;
    if (id === 'activity-goals') return 'day-movement';
    if (id === 'training-plan' || id === 'training-decision') return 'day-runna';
    if (id === 'weather-summary' || id === 'training-weather') return 'day-weather';
    if (id === 'body-battery-day') return 'day-flow';
    if (/sleep/.test(id)) return 'sleep-analysis';
    if (/temperature|lab-recovery|running-zones|measurements/.test(id)) return 'day-movement';
    return 'overview-today';
  }
  document.addEventListener("click", (event) => {
    // Leave alternate-window/tab/download gestures to the browser. Enter on
    // a focused link is still an unmodified primary activation.
    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.defaultPrevented || !(event.target instanceof Element)) return;
    // Planner links cross a shadow boundary. Navigate before the next frame opens the meal dialog.
    const anchor = event.target.closest<HTMLAnchorElement>('a[href^="#"]') ??
      (event.target.closest("#nutrition-intelligence") ? event.composedPath().find(
        (node): node is HTMLAnchorElement => node instanceof HTMLAnchorElement && node.getAttribute("href") === "#nutrition-diary"
      ) : undefined);
    if (!anchor) return;
    const rawId = isOverviewRunFragment(anchor.hash) ? "run-analysis" : decodeURIComponent(anchor.hash.slice(1));
    const targetId = rawId === "nutrition-training-context" ? "run-analysis" : currentTarget(rawId);
    const nextView = sectionViews[targetId];
    if (!nextView) return;
    // The visible week shortcut is already a native fragment link. Let the browser
    // commit its own scroll position before the next pointer is hit-tested.
    // restoreLocation owns disclosure and the selected tab after a native fragment change.
    if (v1 && activeView === "overview" && nextView === "overview" &&
        rawId === "day-week" && anchor.dataset.dashboardView === "overview") {
      if (location.hash === anchor.hash) revealCollapsedTarget(targetId);
      return;
    }
    event.preventDefault();
    const fromActivity = targetId === 'run-analysis' && anchor.dataset.dashboardView === 'performance'
      && (location.hash === '#activity-details' || lastSection.get('performance') === '#activity-details');
    const activity = fromActivity ? get(selectedRun) : null;
    // A Running Tolerance shortcut owns only its Activity Details. Ordinary
    // Analysis follows the untouched dashboard date; explicit dated links still use analyseRun.
    const chosen = activity?.detailOnly ? null : activity;
    const hash = `#${encodeURIComponent(targetId)}`;
    if (location.hash !== hash) history.pushState({ dashboardSection: targetId }, "", hash);
    const linkedNight = targetId === "sleep-analysis" && anchor.matches('#day-flow [data-action="sleep"]');
    if (nextView !== activeView) activateView(nextView, false, linkedNight);
    else announceNavigation(linkedNight);
    userScrollIntent = false;
    if (chosen) analyseRun(chosen);
    lastSection.set(nextView, hash);
    setCurrentSection(targetId);
    revealCollapsedTarget(targetId);
    requestAnimationFrame(() => { if (!userScrollIntent && location.hash === hash) scrollToDashboardTarget(document.getElementById(targetId) ?? panels.get(nextView) ?? null); });
  });

  const restoreLocation = () => {
    // Following a copied run link inside an open tab need not load a new
    // document. Use the same validated identity as the cold startup route.
    const hasRunLink = isOverviewRunFragment(location.hash);
    const linkedRun = hasRunLink ? readOverviewRun(location.hash, zagrebToday()) : null;
    if (hasRunLink) {
      history.replaceState({...history.state, returnToRun: linkedRun}, '', '#run-analysis');
    }
    let targetId = "";
    try { targetId = decodeURIComponent(location.hash.slice(1)); } catch { targetId = location.hash.slice(1); }
    const redirect = currentTarget(targetId);
    if (redirect !== targetId) {
      targetId = redirect;
      history.replaceState(history.state, "", "#" + targetId);
    }
    if (targetId === "nutrition-training-context") {
      targetId = "run-analysis";
      history.replaceState(history.state, "", "#" + targetId);
    }
    // Keep retired nutrition links on the same tab as the startup gate.
    // The nutrition shell also reads the raw hash to select its subsection.
    if (targetId.startsWith("nutrition-") || targetId === "view-nutrition") {
      if (targetId !== "view-nutrition" && !nutritionSectionIds.includes(targetId)) targetId = "nutrition-overview";
      if (location.hash !== "#" + targetId) history.replaceState(history.state, "", "#" + targetId);
    }
    const targetView = sectionViews[targetId];
    if (targetView) {
      lastSection.set(targetView, location.hash);
      activateView(targetView);
      if (linkedRun) analyseRun(linkedRun);
      setCurrentSection(targetId);
      revealCollapsedTarget(targetId);
      requestAnimationFrame(() => { if (!userScrollIntent && location.hash.slice(1) === targetId) scrollToDashboardTarget(document.getElementById(targetId) ?? panels.get(targetView) ?? null); });
      return;
    }
    const hashView = viewFromHash(location.hash);
    const viewId = hashView ?? "overview";
    activateView(viewId, Boolean(hashView));
    setCurrentSection(null);
  };
  window.addEventListener("popstate", restoreLocation);
  // The lazy chart can change the browser's scroll anchor while the tab resumes.
  // Preserve the reader's offset within this report when it is on screen.
  const healthPanel = document.getElementById('health-status-panel') as HTMLDetailsElement | null;
  const healthOffset = () => {
    if (activeView !== 'performance' || !healthPanel?.open || lastSection.get(activeView) !== '#health-status') return;
    const report = healthPanel.getBoundingClientRect();
    const viewport = scrollRoot.getBoundingClientRect();
    if (report.top < viewport.bottom && report.bottom > viewport.top) return report.top - viewport.top;
  };
  const captureView = () => ({
    view:activeView, top:scrollRoot.scrollTop, section:lastSection.get(activeView),
    healthOffset:healthOffset(),
    details:Array.from(panels.get(activeView)!.querySelectorAll<HTMLDetailsElement>('details[id]'), el=>({id:el.id,open:el.open})),
    recoveryTab:activeView === 'overview' ? overviewPanel.querySelector<HTMLElement>('.lab-recovery-tab[aria-selected="true"]')?.id : undefined,
  });
  // A retry explicitly targets the forecast. After the module recovers the layout
  // is taller, so the captured pixel position no longer identifies that control.
  const checkpoint = takeCheckpoint<ReturnType<typeof captureView>>('navigation');
  const retryingWeather = history.state?.weatherRetry && location.hash==='#weather-summary';
  if(retryingWeather) history.replaceState({...history.state,weatherRetry:false},'',location.href);
  const saved = retryingWeather ? undefined : checkpoint;
  const savedSection = saved?.section?.slice(1) || location.hash.slice(1);
  if (saved && currentTarget(savedSection) === savedSection && currentTarget(location.hash.slice(1)) === location.hash.slice(1) && views.some(v=>v.id===saved.view) && (!sectionViews[savedSection] || sectionViews[savedSection]===saved.view)) {
    activateView(saved.view);
    const panel = panels.get(saved.view)!;
    const remaining = new Map(saved.details.map(({id,open})=>[id,open]));
    const lifecycle = new AbortController();
    const observer = new MutationObserver(restoreDisclosures);
    function restoreDisclosures() {
      for (const [id,open] of remaining) {
        const el = document.getElementById(id);
        if (el instanceof HTMLDetailsElement && panel.contains(el)) {
          remaining.delete(id);
          el.open = open;
        }
      }
      if (!remaining.size) lifecycle.abort();
    }
    lifecycle.signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
    observer.observe(panel,{childList:true,subtree:true});
    for(const event of ['pointerdown','keydown','dashboard:navigation']){
      window.addEventListener(event,()=>lifecycle.abort(),{once:true,signal:lifecycle.signal});
    }
    restoreDisclosures();
    if (saved.recoveryTab) panel.querySelector<HTMLButtonElement>('.lab-recovery-tab#'+CSS.escape(saved.recoveryTab))?.click();
    if (saved.section) lastSection.set(saved.view,saved.section);
    setCurrentSection((saved.section ?? (viewFromHash(location.hash) ? '' : location.hash)).slice(1) || null);
    // Lazy modules may grow after startup. Stop following as soon as the user takes over.
    restoredViewport = true;
    const restoreTop = () => {
      if (saved.healthOffset != null && healthPanel?.open) {
        const shift = healthPanel.getBoundingClientRect().top - scrollRoot.getBoundingClientRect().top - saved.healthOffset;
        if (Math.abs(shift)>1) scrollRoot.scrollTo({top:scrollRoot.scrollTop+shift,behavior:'instant'});
        return;
      }
      scrollRoot.scrollTo({top:saved.top,behavior:'instant'});
      if (Math.abs(scrollRoot.scrollTop-saved.top) <= 1) stopFollowingAnchor();
    };
    if (saved.view === "nutrition" && savedSection === "nutrition-ai-recipes") {
      // The chat loads its history in stages. WebKit can deliver two layout
      // changes in one frame, before the saved offset is reachable.
      const resumeChat = () => {
        if (!panel.querySelector('.recipe-chat[aria-busy="false"]')) return;
        stopFollowingAnchor();
        restoreTop();
      };
      anchorObserver = new MutationObserver(resumeChat);
      anchorObserver.observe(panel, {childList:true, subtree:true, attributes:true, attributeFilter:["aria-busy"]});
      resumeChat();
    } else {
      anchorObserver = new ResizeObserver(restoreTop);
      anchorObserver.observe(panel);
      restoreTop();
    }
  } else restoreLocation();
  captureOnBackground('navigation',captureView);
}
