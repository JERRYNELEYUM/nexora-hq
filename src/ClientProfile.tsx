
import { useEffect, useMemo, useState } from "react";
import { supabase } from "./supabase";
import Attachments from "./Attachments";
import {
  ArrowLeft,
  Building2,
  FileText,
  FolderKanban,
  LifeBuoy,
  Wallet,
  RefreshCw,
  ExternalLink,
} from "lucide-react";

type ClientProfileClient = {
  id: string;
  client_name: string;
  business_type: string | null;
  location: string | null;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  status: string;
  created_at: string;
};

type ClientProfileProduct = {
  id: string;
  app_name: string;
  app_code: string;
  description: string | null;
  status: string;
  production_url: string | null;
};

type ClientProfileApplication = {
  id: string;
  client_id: string;
  application_id: string;
  status: string;
  start_date: string | null;
  created_at: string;
};

type Project = {
  id: string;
  client_id: string | null;
  application_id: string | null;
  name: string;
  description: string | null;
  status: string;
  priority: string;
  start_date: string | null;
  due_date: string | null;
  created_at: string;
};

type Task = {
  id: string;
  project_id: string;
  title: string;
  status: string;
  due_date: string | null;
};

type Ticket = {
  id: string;
  title: string;
  description: string | null;
  channel: string;
  status: string;
  priority: string;
  created_at: string;
  resolved_at: string | null;
};

type Invoice = {
  id: string;
  invoice_number: string;
  project_id: string | null;
  status: string;
  currency: string;
  issue_date: string;
  due_date: string | null;
  notes: string | null;
};

type InvoiceItem = {
  id: string;
  invoice_id: string;
  description: string;
  quantity: number;
  unit_price: number;
};

type Payment = {
  id: string;
  invoice_id: string;
  amount: number;
  is_voided: boolean;
};

type Expense = {
  id: string;
  project_id: string | null;
  category: string;
  description: string;
  amount: number;
  currency: string;
  spent_on: string;
  is_voided: boolean;
};

type Props = {
  client: ClientProfileClient;
  organizationId: string;
  apps: ClientProfileProduct[];
  clientApplications: ClientProfileApplication[];
  canWriteFiles: boolean;
  canManageSupport: boolean;
  canAccessFinance: boolean;
  onBack: () => void;
};

type Tab =
  | "Overview"
  | "Applications"
  | "Projects"
  | "Documents"
  | "Support"
  | "Finance";

const money = (amount: number, currency: string) =>
  `${currency} ${amount.toLocaleString(undefined, {
    maximumFractionDigits: 2,
  })}`;

const date = (value: string | null | undefined) =>
  value ? new Date(value).toLocaleDateString() : "—";

const statusClass = (status: string) =>
  `status ${status.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;

export default function ClientProfile({
  client,
  organizationId,
  apps,
  clientApplications,
  canWriteFiles,
  canManageSupport,
  canAccessFinance,
  onBack,
}: Props) {
  const [tab, setTab] = useState<Tab>("Overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [items, setItems] = useState<InvoiceItem[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [reloadKey, setReloadKey] = useState(0);

  const assignedApps = useMemo(
    () => clientApplications.filter((item) => item.client_id === client.id),
    [clientApplications, client.id]
  );

  useEffect(() => {
    let cancelled = false;

    async function loadProfile() {
      if (!supabase || !organizationId) {
        setError("The HQ database connection is not available.");
        setLoading(false);
        return;
      }

      setLoading(true);
      setError("");

      try {
        const db = supabase;

        const projectResult = await db
          .from("projects")
          .select(
            "id,client_id,application_id,name,description,status,priority,start_date,due_date,created_at"
          )
          .eq("organization_id", organizationId)
          .eq("client_id", client.id)
          .order("created_at", { ascending: false });

        if (projectResult.error) throw projectResult.error;

        const loadedProjects = (projectResult.data ?? []) as Project[];
        const projectIds = loadedProjects.map((project) => project.id);

        let loadedTasks: Task[] = [];
        if (projectIds.length) {
          const result = await db
            .from("project_tasks")
            .select("id,project_id,title,status,due_date")
            .eq("organization_id", organizationId)
            .in("project_id", projectIds);

          if (result.error) throw result.error;
          loadedTasks = (result.data ?? []) as Task[];
        }

        let loadedTickets: Ticket[] = [];
        if (canManageSupport) {
          const result = await db
            .from("support_tickets")
            .select(
              "id,title,description,channel,status,priority,created_at,resolved_at"
            )
            .eq("organization_id", organizationId)
            .eq("client_id", client.id)
            .order("created_at", { ascending: false });

          if (result.error) throw result.error;
          loadedTickets = (result.data ?? []) as Ticket[];
        }

        let loadedInvoices: Invoice[] = [];
        let loadedItems: InvoiceItem[] = [];
        let loadedPayments: Payment[] = [];
        let loadedExpenses: Expense[] = [];

        if (canAccessFinance) {
          const invoiceResult = await db
            .from("invoices")
            .select(
              "id,invoice_number,project_id,status,currency,issue_date,due_date,notes"
            )
            .eq("organization_id", organizationId)
            .eq("client_id", client.id)
            .order("created_at", { ascending: false });

          if (invoiceResult.error) throw invoiceResult.error;
          loadedInvoices = (invoiceResult.data ?? []) as Invoice[];

          const invoiceIds = loadedInvoices.map((invoice) => invoice.id);

          if (invoiceIds.length) {
            const [itemResult, paymentResult] = await Promise.all([
              db
                .from("invoice_items")
                .select("id,invoice_id,description,quantity,unit_price")
                .eq("organization_id", organizationId)
                .in("invoice_id", invoiceIds),
              db
                .from("payments")
                .select("id,invoice_id,amount,is_voided")
                .eq("organization_id", organizationId)
                .in("invoice_id", invoiceIds),
            ]);

            if (itemResult.error) throw itemResult.error;
            if (paymentResult.error) throw paymentResult.error;

            loadedItems = (itemResult.data ?? []) as InvoiceItem[];
            loadedPayments = (paymentResult.data ?? []) as Payment[];
          }

          if (projectIds.length) {
            const expenseResult = await db
              .from("expenses")
              .select(
                "id,project_id,category,description,amount,currency,spent_on,is_voided"
              )
              .eq("organization_id", organizationId)
              .in("project_id", projectIds);

            if (expenseResult.error) throw expenseResult.error;
            loadedExpenses = (expenseResult.data ?? []) as Expense[];
          }
        }

        if (!cancelled) {
          setProjects(loadedProjects);
          setTasks(loadedTasks);
          setTickets(loadedTickets);
          setInvoices(loadedInvoices);
          setItems(loadedItems);
          setPayments(loadedPayments);
          setExpenses(loadedExpenses);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load this client's profile data."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadProfile();

    return () => {
      cancelled = true;
    };
  }, [
    organizationId,
    client.id,
    canManageSupport,
    canAccessFinance,
    reloadKey,
  ]);

  const taskCounts = (projectId: string) => {
    const projectTasks = tasks.filter(
      (task) => task.project_id === projectId
    );
    const completed = projectTasks.filter(
      (task) => task.status === "done"
    ).length;

    return {
      total: projectTasks.length,
      completed,
      percentage: projectTasks.length
        ? Math.round((completed / projectTasks.length) * 100)
        : 0,
    };
  };

  const invoiceSummary = useMemo(() => {
    const currencies = new Set(
      invoices
        .filter((invoice) => invoice.status === "sent")
        .map((invoice) => invoice.currency)
    );

    return Array.from(currencies).map((currency) => {
      const relevant = invoices.filter(
        (invoice) =>
          invoice.status === "sent" && invoice.currency === currency
      );

      let billed = 0;
      let collected = 0;
      let outstanding = 0;

      relevant.forEach((invoice) => {
        const total = items
          .filter((item) => item.invoice_id === invoice.id)
          .reduce(
            (sum, item) =>
              sum + Number(item.quantity) * Number(item.unit_price),
            0
          );

        const paid = payments
          .filter(
            (payment) =>
              payment.invoice_id === invoice.id && !payment.is_voided
          )
          .reduce((sum, payment) => sum + Number(payment.amount), 0);

        billed += total;
        collected += paid;
        outstanding += Math.max(total - paid, 0);
      });

      return { currency, billed, collected, outstanding };
    });
  }, [invoices, items, payments]);

  const totalExpenses = useMemo(() => {
    return expenses
      .filter((expense) => !expense.is_voided)
      .reduce<Record<string, number>>((result, expense) => {
        result[expense.currency] =
          (result[expense.currency] ?? 0) + Number(expense.amount);
        return result;
      }, {});
  }, [expenses]);

  const tabs: Tab[] = [
    "Overview",
    "Applications",
    "Projects",
    "Documents",
    ...(canManageSupport ? ["Support" as Tab] : []),
    ...(canAccessFinance ? ["Finance" as Tab] : []),
  ];

  return (
    <div>
      <div className="toolbar" style={{ marginBottom: 18 }}>
        <div>
          <button className="secondary" onClick={onBack}>
            <ArrowLeft size={16} /> Back to Clients
          </button>
          <h2 style={{ marginBottom: 4, marginTop: 14 }}>
            {client.client_name}
          </h2>
          <p className="muted">
            Client 360° Profile · {client.location || "Location not specified"}
          </p>
        </div>

        <button
          className="secondary"
          onClick={() => setReloadKey((value) => value + 1)}
          disabled={loading}
        >
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="toolbar">
          <div>
            <strong>{client.client_name}</strong>
            <div className="muted tiny">
              {client.business_type || "Business type not specified"}
            </div>
          </div>
          <span className={statusClass(client.status)}>{client.status}</span>
        </div>

        <div className="stats" style={{ marginTop: 16 }}>
          <div className="stat-card">
            <Building2 size={19} />
            <div className="muted tiny">Applications</div>
            <strong>{assignedApps.length}</strong>
          </div>
          <div className="stat-card">
            <FolderKanban size={19} />
            <div className="muted tiny">Projects</div>
            <strong>{projects.length}</strong>
          </div>
          {canManageSupport && (
            <div className="stat-card">
              <LifeBuoy size={19} />
              <div className="muted tiny">Support tickets</div>
              <strong>{tickets.length}</strong>
            </div>
          )}
          {canAccessFinance && (
            <div className="stat-card">
              <Wallet size={19} />
              <div className="muted tiny">Invoices</div>
              <strong>{invoices.length}</strong>
            </div>
          )}
        </div>
      </div>

      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="toolbar" style={{ justifyContent: "flex-start" }}>
          {tabs.map((item) => (
            <button
              key={item}
              className={tab === item ? "primary" : "secondary"}
              onClick={() => setTab(item)}
            >
              {item}
            </button>
          ))}
        </div>
      </div>

      {loading && <div className="panel muted">Loading client profile…</div>}

      {error && (
        <div className="panel" style={{ color: "#b42318" }}>
          {error}
          <p className="tiny muted">
            Some profile information may be unavailable until the issue is
            resolved.
          </p>
        </div>
      )}

      {!loading && tab === "Overview" && (
        <div className="two-col">
          <section className="panel">
            <h3>Business information</h3>
            <p><strong>Business:</strong> {client.client_name}</p>
            <p><strong>Business type:</strong> {client.business_type || "—"}</p>
            <p><strong>Location:</strong> {client.location || "—"}</p>
            <p><strong>Account status:</strong> {client.status}</p>
            <p><strong>Registered:</strong> {date(client.created_at)}</p>
            {client.notes && <p><strong>Notes:</strong> {client.notes}</p>}
          </section>

          <section className="panel">
            <h3>Contact information</h3>
            <p><strong>Contact person:</strong> {client.contact_person || "—"}</p>
            <p><strong>Phone:</strong> {client.phone || "—"}</p>
            <p><strong>Email:</strong> {client.email || "—"}</p>
          </section>

          <section className="panel">
            <h3>Recent projects</h3>
            {projects.length === 0 ? (
              <p className="muted">No projects registered for this client.</p>
            ) : (
              projects.slice(0, 5).map((project) => (
                <div key={project.id} style={{ marginBottom: 12 }}>
                  <strong>{project.name}</strong>
                  <div className="muted tiny">
                    {project.status} · {taskCounts(project.id).percentage}% task completion
                  </div>
                </div>
              ))
            )}
          </section>

          <section className="panel">
            <h3>HQ management note</h3>
            <p className="muted">
              This profile provides a central view of the client's Nexora
              relationship. Nexora Stay and Nexora POS continue operating
              independently with their own application data and offline
              synchronization.
            </p>
          </section>
        </div>
      )}

      {!loading && tab === "Applications" && (
        <section className="panel">
          <h3>Assigned applications</h3>
          {assignedApps.length === 0 ? (
            <p className="muted">No applications assigned to this client.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Application</th>
                    <th>Assignment status</th>
                    <th>Start date</th>
                    <th>Deployment</th>
                  </tr>
                </thead>
                <tbody>
                  {assignedApps.map((assignment) => {
                    const app = apps.find(
                      (item) => item.id === assignment.application_id
                    );
                    return (
                      <tr key={assignment.id}>
                        <td>
                          <strong>{app?.app_name || "Application"}</strong>
                          <div className="muted tiny">
                            {app?.app_code || ""}
                          </div>
                        </td>
                        <td>
                          <span className={statusClass(assignment.status)}>
                            {assignment.status}
                          </span>
                        </td>
                        <td>{date(assignment.start_date)}</td>
                        <td>
                          {app?.production_url ? (
                            <a
                              href={app.production_url}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Open app <ExternalLink size={12} />
                            </a>
                          ) : (
                            app?.status || "Not specified"
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {!loading && tab === "Projects" && (
        <section className="panel">
          <h3>Client projects</h3>
          {projects.length === 0 ? (
            <p className="muted">No projects registered for this client.</p>
          ) : (
            projects.map((project) => {
              const progress = taskCounts(project.id);
              return (
                <div
                  key={project.id}
                  className="panel"
                  style={{ marginBottom: 12, boxShadow: "none" }}
                >
                  <div className="toolbar">
                    <strong>{project.name}</strong>
                    <span className={statusClass(project.status)}>
                      {project.status}
                    </span>
                  </div>
                  <p className="muted tiny">{project.description || "No description"}</p>
                  <p className="tiny">
                    Priority: {project.priority} · Due: {date(project.due_date)}
                  </p>
                  <div className="muted tiny">
                    Tasks completed: {progress.completed}/{progress.total}
                    {" · "}{progress.percentage}%
                  </div>
                </div>
              );
            })
          )}
        </section>
      )}

      {!loading && tab === "Documents" && (
        <section className="panel">
          <h3><FileText size={18} /> Client documents</h3>
          <Attachments
            organizationId={organizationId}
            entityType="client"
            entityId={client.id}
            canWrite={canWriteFiles}
            title="Client documents"
          />
        </section>
      )}

      {!loading && tab === "Support" && canManageSupport && (
        <section className="panel">
          <h3>Support history</h3>
          {tickets.length === 0 ? (
            <p className="muted">No support tickets registered for this client.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Ticket</th>
                    <th>Priority</th>
                    <th>Status</th>
                    <th>Channel</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {tickets.map((ticket) => (
                    <tr key={ticket.id}>
                      <td>
                        <strong>{ticket.title}</strong>
                        <div className="muted tiny">
                          {ticket.description || ""}
                        </div>
                      </td>
                      <td>{ticket.priority}</td>
                      <td>
                        <span className={statusClass(ticket.status)}>
                          {ticket.status}
                        </span>
                      </td>
                      <td>{ticket.channel}</td>
                      <td>{date(ticket.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {!loading && tab === "Finance" && canAccessFinance && (
        <div>
          <section className="panel" style={{ marginBottom: 16 }}>
            <h3>Invoice summary</h3>
            {invoiceSummary.length === 0 ? (
              <p className="muted">No sent invoices available for this client.</p>
            ) : (
              <div className="stats">
                {invoiceSummary.map((summary) => (
                  <div className="stat-card" key={summary.currency}>
                    <strong>{summary.currency}</strong>
                    <div className="muted tiny">Billed</div>
                    <strong>{money(summary.billed, summary.currency)}</strong>
                    <div className="muted tiny">Collected</div>
                    <strong>{money(summary.collected, summary.currency)}</strong>
                    <div className="muted tiny">Outstanding</div>
                    <strong>{money(summary.outstanding, summary.currency)}</strong>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="panel" style={{ marginBottom: 16 }}>
            <h3>Invoices</h3>
            {invoices.length === 0 ? (
              <p className="muted">No invoices registered.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Invoice</th>
                      <th>Issue date</th>
                      <th>Status</th>
                      <th>Total</th>
                      <th>Paid</th>
                      <th>Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoices.map((invoice) => {
                      const total = items
                        .filter((item) => item.invoice_id === invoice.id)
                        .reduce(
                          (sum, item) =>
                            sum + Number(item.quantity) * Number(item.unit_price),
                          0
                        );
                      const paid = payments
                        .filter(
                          (payment) =>
                            payment.invoice_id === invoice.id &&
                            !payment.is_voided
                        )
                        .reduce((sum, payment) => sum + Number(payment.amount), 0);
                      const balance =
                        invoice.status === "void"
                          ? 0
                          : Math.max(total - paid, 0);

                      return (
                        <tr key={invoice.id}>
                          <td>{invoice.invoice_number}</td>
                          <td>{date(invoice.issue_date)}</td>
                          <td>
                            <span className={statusClass(invoice.status)}>
                              {invoice.status}
                            </span>
                          </td>
                          <td>{money(total, invoice.currency)}</td>
                          <td>{money(paid, invoice.currency)}</td>
                          <td>{money(balance, invoice.currency)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="panel">
            <h3>Project expenses</h3>
            {Object.keys(totalExpenses).length === 0 ? (
              <p className="muted">No project expenses registered.</p>
            ) : (
              Object.entries(totalExpenses).map(([currency, amount]) => (
                <p key={currency}>
                  <strong>{currency}:</strong> {money(amount, currency)}
                </p>
              ))
            )}
          </section>
        </div>
      )}
    </div>
  );
}
