import { store } from "./handlerHelpers";
import { SovSheetConfigSchema, type ColumnId, type RowId, type Sheet } from "../../model";
import { useCostCodeStore } from "../../state/costCodeStore";
import { applyRetentionRelease, buildAdvancePeriodUpdates, certifySovApplication, createSovApplicationSnapshot, evaluateProjectSov, evaluateSovSheet, isSovSheet, proposeSovFromProgress, sovProgressCellUpdates } from "../../engine/scheduleOfValues";
import type * as _AT from "../actions/sovActions";

function localBytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin);
}
function sovContext() {
  const s = store();
  const baseCurrency = s.sheet.cost?.baseCurrency ?? "USD";
  const exchangeRates = s.sheet.cost?.exchangeRates ?? [];
  const asOf = s.sheet.schedule.dataDate ?? s.sheet.schedule.projectStart ?? "1970-01-01";
  const costCodes = useCostCodeStore.getState().codes;
  return { s, baseCurrency, exchangeRates, asOf, costCodes };
}
function resolveSovSheet(sheetId?: string): Sheet | null {
  const s = store();
  if (sheetId) {
    const found = s.sheets.find((sh) => String(sh.id) === sheetId);
    return found && isSovSheet(found) ? found : null;
  }
  if (isSovSheet(s.sheet)) return s.sheet;
  return s.sheets.find(isSovSheet) ?? null;
}

export const h_project_addSovSheet: (args: _AT.P_project_addSovSheet) => unknown = ({
    name,
    direction,
    counterparty,
    contractRef,
    currency,
    defaultRetentionPercent,
    materialsRetentionPercent,
    switchTo,
  }) => {
    const s = store();
    const id = s.addSovSheet({
      name,
      direction,
      counterparty,
      contractRef,
      currency,
      defaultRetentionPercent,
      materialsRetentionPercent: materialsRetentionPercent ?? null,
      switchTo,
    });
    const created = store().sheets.find((sh) => sh.id === id);
    return {
      id,
      name: created?.name ?? name ?? "Schedule of Values",
      direction,
      counterparty: counterparty?.trim() ?? "",
      active: store().sheet.id === id,
      count: store().sheets.length,
    };
  };
export const h_sov_summary: (args: _AT.P_sov_summary) => unknown = ({ sheetId }) => {
    const { s, baseCurrency, exchangeRates, asOf, costCodes } = sovContext();
    const portfolio = evaluateProjectSov(s.sheets, costCodes, baseCurrency, exchangeRates, asOf);
    const focused = sheetId
      ? portfolio.sheets.find((sh) => sh.sheetId === sheetId) ?? null
      : portfolio.sheets.find((sh) => sh.sheetId === String(s.sheet.id)) ?? portfolio.sheets[0] ?? null;
    if (sheetId && !focused) {
      return { error: `No Schedule of Values sheet "${sheetId}" in this project.` };
    }
    return {
      ...portfolio,
      focused,
    };
  };
export const h_sov_configure: (args: _AT.P_sov_configure) => unknown = ({
    sheetId,
    direction,
    counterparty,
    contractRef,
    currency,
    defaultRetentionPercent,
    materialsRetentionPercent,
  }) => {
    const target = resolveSovSheet(sheetId);
    if (!target) return { error: "No Schedule of Values sheet found in this project." };
    const { s } = sovContext();
    s.updateSovConfig(target.id, (prev) =>
      SovSheetConfigSchema.parse({
        ...prev,
        ...(direction !== undefined ? { direction } : {}),
        ...(counterparty !== undefined ? { counterparty: counterparty.trim() } : {}),
        ...(contractRef !== undefined ? { contractRef: contractRef.trim() } : {}),
        ...(currency !== undefined ? { currency: currency.trim().toUpperCase() } : {}),
        ...(defaultRetentionPercent !== undefined ? { defaultRetentionPercent } : {}),
        ...(materialsRetentionPercent !== undefined ? { materialsRetentionPercent } : {}),
      }),
    );
    const updated = resolveSovSheet(String(target.id))!;
    return {
      sheetId: updated.id,
      name: updated.name,
      sov: updated.sov,
    };
  };
export const h_sov_proposeFromProgress: (args: _AT.P_sov_proposeFromProgress) => unknown = ({ sheetId, apply }) => {
    const target = resolveSovSheet(sheetId);
    if (!target) {
      return {
        kind: "sovProgressProposal",
        sheetId: sheetId ?? "",
        sheetName: "",
        applied: false,
        currency: "USD",
        changes: [],
        unchangedCount: 0,
        unlinkedCount: 0,
        totalBefore: 0,
        totalAfter: 0,
        totalDelta: 0,
        blocked: "No Schedule of Values sheet found in this project.",
      };
    }
    const { s, baseCurrency, exchangeRates, asOf, costCodes } = sovContext();
    const proposal = proposeSovFromProgress(target, s.sheets, costCodes, baseCurrency, exchangeRates, asOf);
    if (!apply || proposal.blocked) {
      return proposal;
    }
    const updates = sovProgressCellUpdates(target, proposal);
    if (updates.length > 0) {
      s.applySovCells(
        target.id,
        updates.map((u) => ({
          rowId: u.rowId as RowId,
          colId: u.colId as ColumnId,
          value: u.value,
        })),
      );
    }
    return {
      ...proposal,
      applied: true,
    };
  };
export const h_sov_submitApplication: (args: _AT.P_sov_submitApplication) => unknown = ({ sheetId, periodLabel, periodEnd, status, at }) => {
    const target = resolveSovSheet(sheetId);
    if (!target) return { error: "No Schedule of Values sheet found in this project." };
    const { s, baseCurrency, exchangeRates, asOf, costCodes } = sovContext();
    const ev = evaluateSovSheet(target, s.sheets, costCodes, baseCurrency, exchangeRates, asOf);
    const app = createSovApplicationSnapshot(ev, { periodLabel, periodEnd, status, at });
    s.updateSovConfig(target.id, (prev) => ({
      ...prev,
      applications: [...prev.applications, app],
    }));
    return {
      sheetId: target.id,
      sheetName: target.name,
      currency: ev.currency,
      application: app,
    };
  };
export const h_sov_certifyApplication: (args: _AT.P_sov_certifyApplication) => unknown = ({
    sheetId,
    applicationId,
    status,
    certifiedBy,
    at,
    paymentNoticeDate,
    payLessNoticeDate,
    payLessReason,
    lineOverrides,
    advancePeriod,
  }) => {
    const target = resolveSovSheet(sheetId);
    if (!target || !target.sov) return { error: "No Schedule of Values sheet found in this project." };
    const { s, baseCurrency, exchangeRates, asOf, costCodes } = sovContext();
    const ev = evaluateSovSheet(target, s.sheets, costCodes, baseCurrency, exchangeRates, asOf);
    const apps = target.sov.applications;
    const app = applicationId
      ? apps.find((a) => String(a.id) === applicationId)
      : apps[apps.length - 1];
    if (!app) {
      return { error: "No payment application found to certify on this SOV sheet." };
    }

    const updatedApp = certifySovApplication({
      application: app,
      priorApplications: apps,
      releasedFraction: ev.releasedFraction,
      status,
      certifiedBy,
      at,
      paymentNoticeDate: paymentNoticeDate ?? null,
      payLessNoticeDate: payLessNoticeDate ?? null,
      payLessReason,
      lineOverrides,
    });

    s.updateSovConfig(target.id, (prev) => ({
      ...prev,
      applications: prev.applications.map((a) => (a.id === updatedApp.id ? updatedApp : a)),
    }));

    if (advancePeriod && updatedApp.status === "certified") {
      const updates = buildAdvancePeriodUpdates(target, updatedApp);
      if (updates.length > 0) {
        s.applySovCells(
          target.id,
          updates.map((u) => ({
            rowId: u.rowId as RowId,
            colId: u.colId as ColumnId,
            value: u.value as Sheet["rows"][number]["cells"][string],
          })),
        );
      }
    }

    return {
      sheetId: target.id,
      sheetName: target.name,
      direction: ev.direction,
      currency: ev.currency,
      advanced: Boolean(advancePeriod && updatedApp.status === "certified"),
      application: updatedApp,
    };
  };
export const h_sov_releaseRetention: (args: _AT.P_sov_releaseRetention) => unknown = ({ sheetId, stepId, releasePercent, label, at, note }) => {
    const target = resolveSovSheet(sheetId);
    if (!target || !target.sov) return { error: "No Schedule of Values sheet found in this project." };
    const { s, baseCurrency, exchangeRates, asOf, costCodes } = sovContext();
    const ev = evaluateSovSheet(target, s.sheets, costCodes, baseCurrency, exchangeRates, asOf);
    try {
      const res = applyRetentionRelease(target.sov, ev, { stepId, releasePercent, label, at, note });
      s.updateSovConfig(target.id, () => res.config);
      return {
        sheetId: target.id,
        sheetName: target.name,
        currency: ev.currency,
        step: res.step,
        releasedFraction: res.releasedFraction,
        releasedAmount: res.releasedAmount,
      };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  };
export const h_sov_export: (args: _AT.P_sov_export) => unknown = async ({ sheetId, applicationId, layout, format, now }) => {
    const target = resolveSovSheet(sheetId);
    if (!target) return { error: "No Schedule of Values sheet found in this project." };
    const { s, baseCurrency, exchangeRates, asOf, costCodes } = sovContext();
    const ev = evaluateSovSheet(target, s.sheets, costCodes, baseCurrency, exchangeRates, asOf);
    const app = applicationId
      ? ev.applications.find((a) => String(a.id) === applicationId)
      : undefined;
    if (applicationId && !app) {
      return { error: `No payment application "${applicationId}" found on "${target.name}".` };
    }

    const stem = `${target.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "sov"}-${layout}`;
    if (format === "pdf") {
      const [{ ensureFamilyLoaded, faceLibrary, faceMeasurer, SHIPPED_FAMILY }, { sovToPdfPages }, { pagesToPdf }] =
        await Promise.all([
          import("../../output/faceStore"),
          import("../../output/sovReport"),
          import("../../output/pdf"),
        ]);
      await ensureFamilyLoaded(SHIPPED_FAMILY);
      const { pages } = sovToPdfPages(ev, {
        layout,
        app,
        family: SHIPPED_FAMILY,
        measure: faceMeasurer(SHIPPED_FAMILY) ?? undefined,
      });
      const bytes = pagesToPdf(pages, { library: faceLibrary() });
      return {
        filename: `${stem}.pdf`,
        mime: "application/pdf",
        artifact: "pdf" as const,
        base64: localBytesToBase64(bytes),
        pages: pages.length,
        layout,
        currency: ev.currency,
      };
    }
    const { exportSovCsv, exportSovJson, exportSovXlsx } = await import("../../io/export/sovExport");
    if (format === "xlsx") {
      const bytes = exportSovXlsx(ev, now ?? 0, layout, app);
      return {
        filename: `${stem}.xlsx`,
        mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        artifact: "xlsx" as const,
        base64: localBytesToBase64(bytes),
        layout,
        currency: ev.currency,
      };
    }
    if (format === "json") {
      return {
        filename: `${stem}.json`,
        mime: "application/json;charset=utf-8",
        artifact: "json" as const,
        text: exportSovJson(ev, app),
        layout,
        currency: ev.currency,
      };
    }
    return {
      filename: `${stem}.csv`,
      mime: "text/csv;charset=utf-8",
      artifact: "csv" as const,
      text: exportSovCsv(ev, layout, app),
      layout,
      currency: ev.currency,
    };
  };
