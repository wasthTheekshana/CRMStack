import { todayInColombo } from '../lib/dates';
import { toXlsxBuffer } from '../lib/xlsxExport';
import { Request, Response } from 'express';
import { canViewPrice } from '../lib/pricing';
import {
  REPORT_COLUMNS, REPORT_NAMES, ReportName, computeAlerts, distinctStatuses, filterRows, reportAllowed, reportRows,
  summarize, toCsv, JobReportRow,
} from '../lib/jobReports';
import { findJobReportRows, findOmNames } from '../models/jobReportModel';
import { findConfigByTenantId } from '../models/tenantConfigModel';
import { deliverJobAlerts } from '../services/jobAlertService';

const today = () => todayInColombo();
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const isDate = (v: string | undefined) => v === undefined || /^\d{4}-\d{2}-\d{2}$/.test(v);

/** GET /api/jobs/overview — funnel counts, conversion and alerts, limited to what the role may see */
export async function getOverview(req: Request, res: Response) {
  try {
    const { role, userId, tenantId } = req.user!;
    const filter = { track: str(req.query.track), division: str(req.query.division), omId: str(req.query.omId),
      stage: str(req.query.stage), status: str(req.query.status), from: str(req.query.from), to: str(req.query.to) };
    if (!isDate(filter.from) || !isDate(filter.to)) {
      res.status(400).json({ error: 'from and to must be dates written YYYY-MM-DD' });
      return;
    }
    const all = await findJobReportRows(tenantId, userId, role);
    // Blank the amount wherever the viewer may not see prices, so no later step can leak it.
    const safe: JobReportRow[] = all.map((r) =>
      canViewPrice(role, r.stage, r.track) ? r : { ...r, latestAmount: null });
    const rows = filterRows(safe, filter);
    res.json({
      ...summarize(rows, (r) => canViewPrice(role, r.stage, r.track)),
      // Choices for the filters come from every job this role can see, not the filtered ones.
      statuses: distinctStatuses(safe),
      operationManagers: await findOmNames(tenantId, [...new Set(safe.map((r) => r.omId).filter(Boolean))]),
      // Alerts always look at every job the role can see, whatever the dashboard filter.
      alerts: computeAlerts(safe, today(), role, (await findConfigByTenantId(tenantId))?.alertConfig),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

/** GET /api/jobs/reports/:name — one-click CSV export */
export async function exportReport(req: Request, res: Response) {
  try {
    const { role, userId, tenantId } = req.user!;
    const asXlsx = /\.xlsx$/.test(String(req.params.name)) || req.query.format === 'xlsx';
    const name = String(req.params.name).replace(/\.(csv|xlsx)$/, '') as ReportName;
    if (!REPORT_NAMES.includes(name)) {
      res.status(404).json({ error: 'Unknown report' });
      return;
    }
    if (!reportAllowed(name, role)) {
      res.status(403).json({ error: 'Your role cannot export this report' });
      return;
    }
    const rows = await findJobReportRows(tenantId, userId, role);
    if (asXlsx) {
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${name}-${today()}.xlsx"`);
      res.send(toXlsxBuffer(REPORT_COLUMNS[name], reportRows(name, rows, today()), name));
      return;
    }
    const csv = toCsv(REPORT_COLUMNS[name], reportRows(name, rows, today()));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${name}-${today()}.csv"`);
    res.send('\uFEFF' + csv);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

/** POST /api/jobs/alerts/run — admin only: deliver today's new alerts now (the scheduler also does this daily) */
export async function runAlerts(req: Request, res: Response) {
  try {
    if (req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Admin only' });
      return;
    }
    res.json(await deliverJobAlerts(req.user!.tenantId));
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}
