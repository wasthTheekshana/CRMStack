import { Request, Response } from 'express';
import { query } from '../config/db';
import { SALES_VISIBLE_STAGES } from '../lib/pricing';
import { getWonStageNames, findConfigByTenantId, DashboardWidget } from '../models/tenantConfigModel';

export async function getKpis(req: Request, res: Response) {
  const isAdmin  = req.user!.role === 'admin';
  const userId   = req.user!.userId;
  const tenantId = req.user!.tenantId;

  const role = req.user!.role;
  // Sales see every job (the team covers for each other); other roles stay owner-scoped here.
  const ownerClause = isAdmin ? '' : role === 'sales' ? 'AND (j.lead_id IS NOT NULL OR l.owner_id = $2)' : 'AND l.owner_id = $2';
  const params      = isAdmin ? [tenantId] : [tenantId, userId];

  // Job leads carry no stored amount: their revenue is the latest price version, counted only
  // where this role may see prices (same rule as canViewPrice). Non-job leads use the stored amount.
  const visible = isAdmin ? 'TRUE'
    : role === 'sales' ? `j.stage IN (${SALES_VISIBLE_STAGES.map((st) => `'${st.replace(/'/g, "''")}'`).join(', ')})`
    : 'FALSE';
  const rev = `(CASE WHEN j.lead_id IS NULL THEN l.estimated_revenue
       WHEN ${visible} THEN COALESCE((SELECT p.amount FROM price_versions p
            WHERE p.lead_id = l.id AND p.tenant_id = l.tenant_id ORDER BY p.version_no DESC LIMIT 1), 0)
       ELSE 0 END)`;
  const from = `FROM leads l LEFT JOIN lead_jobs j ON j.lead_id = l.id AND j.tenant_id = l.tenant_id
         WHERE l.is_deleted = FALSE AND l.tenant_id = $1 ${ownerClause}`;

  // Get the tenant's won stage names for accurate active_deals count
  const wonStageNames = await getWonStageNames(tenantId);
  const wonClause     = wonStageNames.length > 0
    ? `AND l.sales_stage NOT IN (${wonStageNames.map((_, i) => `$${params.length + i + 1}`).join(', ')})`
    : '';
  const summaryParams = [...params, ...wonStageNames];

  try {
    const [summary, byStage, bySolution, topCustomers] = await Promise.all([
      query(
        `SELECT
           COUNT(DISTINCT l.company_name)                 AS companies,
           COUNT(*)                                        AS total_leads,
           COUNT(*) FILTER (WHERE true ${wonClause})      AS active_deals,
           SUM(${rev})                                     AS total_revenue,
           SUM(${rev} * l.probability / 100.0)            AS weighted_revenue
         ${from}`,
        summaryParams
      ),
      query(
        `SELECT l.sales_stage AS sales_stage, COUNT(*) AS count, SUM(${rev}) AS revenue
         ${from}
         GROUP BY l.sales_stage
         ORDER BY COUNT(*) DESC`,
        params
      ),
      query(
        `SELECT l.solution AS solution, COUNT(*) AS count, SUM(${rev}) AS revenue
         ${from}
         GROUP BY l.solution
         ORDER BY revenue DESC`,
        params
      ),
      query(
        `SELECT l.company_name AS company_name, l.sales_stage AS sales_stage, ${rev} AS estimated_revenue,
                l.probability AS probability, l.owner_email AS owner_email
         ${from}
         ORDER BY estimated_revenue DESC
         LIMIT 5`,
        params
      ),
    ]);

    const s = summary.rows[0];
    res.json({
      summary: {
        companies:       parseInt(s.companies),
        totalLeads:      parseInt(s.total_leads),
        activeDeals:     parseInt(s.active_deals),
        totalRevenue:    parseFloat(s.total_revenue)    || 0,
        weightedRevenue: parseFloat(s.weighted_revenue) || 0,
      },
      byStage: byStage.rows.map(r => ({
        stage:   r.sales_stage,
        count:   parseInt(r.count),
        revenue: parseFloat(r.revenue) || 0,
      })),
      bySolution: bySolution.rows.map(r => ({
        solution: r.solution,
        count:    parseInt(r.count),
        revenue:  parseFloat(r.revenue) || 0,
      })),
      topCustomers: topCustomers.rows.map(r => ({
        companyName:      r.company_name,
        salesStage:       r.sales_stage,
        estimatedRevenue: parseFloat(r.estimated_revenue),
        probability:      r.probability,
        ownerEmail:       r.owner_email,
      })),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

export async function getCustomWidgets(req: Request, res: Response) {
  const isAdmin  = req.user!.role === 'admin';
  const userId   = req.user!.userId;
  const tenantId = req.user!.tenantId;

  try {
    const config = await findConfigByTenantId(tenantId);
    if (!config || config.dashboardWidgets.length === 0) {
      res.json({ widgets: [] });
      return;
    }

    const roleFilter = isAdmin ? 'admin' : 'sales';
    const widgets = config.dashboardWidgets.filter(
      (w: DashboardWidget) => w.role === 'both' || w.role === roleFilter
    );

    const ownerClause = isAdmin ? '' : 'AND owner_id = $2';
    const baseParams  = isAdmin ? [tenantId] : [tenantId, userId];

    // Each widget's query is independent — no shared transaction or data dependency —
    // so run them concurrently instead of paying the sum of every round trip serially.
    const results = await Promise.all(widgets.map(async (widget) => {
      const fieldParam = widget.field_id;

      if (widget.type === 'group_by' && widget.group_by_field) {
        const groupField = widget.group_by_field;
        const result = await query(
          `SELECT
             custom_fields->>$${baseParams.length + 1} AS group_key,
             SUM((custom_fields->>$${baseParams.length + 2})::numeric) AS total,
             AVG((custom_fields->>$${baseParams.length + 2})::numeric) AS average,
             COUNT(*) AS count
           FROM leads
           WHERE is_deleted = FALSE AND tenant_id = $1 ${ownerClause}
             AND custom_fields->>$${baseParams.length + 2} IS NOT NULL
           GROUP BY custom_fields->>$${baseParams.length + 1}
           ORDER BY total DESC`,
          [...baseParams, groupField, fieldParam]
        );
        return {
          id:         widget.id,
          name:       widget.name,
          chart_type: widget.chart_type,
          field_id:   widget.field_id,
          data:       result.rows.map((r: any) => ({
            group:   r.group_key ?? 'Unknown',
            total:   parseFloat(r.total) || 0,
            average: parseFloat(r.average) || 0,
            count:   parseInt(r.count),
          })),
        };
      } else {
        // Scalar aggregation (sum, average, count, min, max)
        const aggMap: Record<string, string> = {
          sum:     'SUM',
          average: 'AVG',
          count:   'COUNT',
          min:     'MIN',
          max:     'MAX',
        };
        const aggFunc = aggMap[widget.type] || 'SUM';

        const valueExpr = widget.type === 'count'
          ? 'COUNT(*)'
          : `${aggFunc}((custom_fields->>$${baseParams.length + 1})::numeric)`;

        const result = await query(
          `SELECT ${valueExpr} AS value
           FROM leads
           WHERE is_deleted = FALSE AND tenant_id = $1 ${ownerClause}
             ${widget.type !== 'count' ? `AND custom_fields->>$${baseParams.length + 1} IS NOT NULL` : ''}`,
          widget.type === 'count' ? baseParams : [...baseParams, fieldParam]
        );

        return {
          id:         widget.id,
          name:       widget.name,
          chart_type: widget.chart_type,
          field_id:   widget.field_id,
          data:       { value: parseFloat(result.rows[0]?.value) || 0 },
        };
      }
    }));

    res.json({ widgets: results });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}
