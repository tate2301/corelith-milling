"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { BkTabs } from "@/components/books/ui";
import {
  Button,
  Check,
  Drawer,
  Field,
  Icon,
  Input,
  Select,
  TableFoot,
  TableShell,
} from "@/components/core";
import { KitPage, OwnsChrome } from "@/components/management/ui";
import { ManagementShell } from "@/components/settings/management-shell";
import { useToast } from "@/components/ui/use-toast";
import {
  fetchCompensationRules,
  fetchCompensationTemplates,
  type CompensationRuleRecord,
  type CompensationTemplateRecord,
} from "@/lib/api";
import { fetchJson, getApiErrorMessage } from "@/lib/api-client";

type ActiveTab = "templates" | "rules";

const EMPLOYMENT_LABEL: Record<string, string> = {
  FULL_TIME: "Full time",
  PART_TIME: "Part time",
  CONTRACT: "Contract",
  CASUAL: "Casual",
};

const n2 = (n: number) =>
  n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function PayrollCompensationSettingsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [tab, setTab] = React.useState<ActiveTab>("templates");

  const [templateDrawerOpen, setTemplateDrawerOpen] = React.useState(false);
  const [tplName, setTplName] = React.useState("");
  const [tplDesc, setTplDesc] = React.useState("");
  const [tplBase, setTplBase] = React.useState("1000");
  const [tplCurrency, setTplCurrency] = React.useState("USD");
  const [tplType, setTplType] = React.useState<string>("FULL_TIME");

  const [ruleDrawerOpen, setRuleDrawerOpen] = React.useState(false);
  const [ruleName, setRuleName] = React.useState("");
  const [ruleType, setRuleType] = React.useState<"ALLOWANCE" | "DEDUCTION">("ALLOWANCE");
  const [ruleCalc, setRuleCalc] = React.useState<"FIXED" | "PERCENT">("FIXED");
  const [ruleValue, setRuleValue] = React.useState("100");
  const [ruleTaxable, setRuleTaxable] = React.useState(true);

  const { data: templatesData, isLoading: loadingTemplates } = useQuery({
    queryKey: ["compensation-templates"],
    queryFn: () => fetchCompensationTemplates({ limit: 100 }),
  });
  const templates = templatesData?.data ?? [];

  const { data: rulesData, isLoading: loadingRules } = useQuery({
    queryKey: ["compensation-rules"],
    queryFn: () => fetchCompensationRules({ limit: 100 }),
  });
  const rules = rulesData?.data ?? [];

  const createTemplateMutation = useMutation({
    mutationFn: () =>
      fetchJson("/api/compensation/templates", {
        method: "POST",
        body: JSON.stringify({
          name: tplName.trim(),
          description: tplDesc.trim() || undefined,
          baseAmount: parseFloat(tplBase) || 0,
          currency: tplCurrency,
          employmentType: tplType,
          isActive: true,
        }),
      }),
    onSuccess: () => {
      toast({ title: "Pay template added", variant: "success" });
      setTemplateDrawerOpen(false);
      setTplName("");
      setTplDesc("");
      setTplBase("1000");
      void queryClient.invalidateQueries({ queryKey: ["compensation-templates"] });
    },
    onError: (err) => {
      toast({
        title: "Could not create template",
        description: getApiErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const createRuleMutation = useMutation({
    mutationFn: () =>
      fetchJson("/api/compensation/rules", {
        method: "POST",
        body: JSON.stringify({
          name: ruleName.trim(),
          type: ruleType,
          calcMethod: ruleCalc,
          value: parseFloat(ruleValue) || 0,
          taxable: ruleTaxable,
          currency: "USD",
          isActive: true,
        }),
      }),
    onSuccess: () => {
      toast({ title: "Rule added", variant: "success" });
      setRuleDrawerOpen(false);
      setRuleName("");
      setRuleValue("100");
      void queryClient.invalidateQueries({ queryKey: ["compensation-rules"] });
    },
    onError: (err) => {
      toast({
        title: "Could not create rule",
        description: getApiErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const body = (
    <KitPage
      title="Compensation rules"
      mark={<Icon name="payments" />}
      flush
      actions={
        tab === "templates" ? (
          <Button
            variant="primary"
            icon="plus"
            shortcut="N"
            onClick={() => setTemplateDrawerOpen(true)}
          >
            New template
          </Button>
        ) : (
          <Button
            variant="primary"
            icon="plus"
            shortcut="N"
            onClick={() => setRuleDrawerOpen(true)}
          >
            New rule
          </Button>
        )
      }
    >
      <div style={{ padding: "28px 24px 0" }}>
        <div className="finding" style={{ padding: 0 }}>
          <p className="lede-figure">
            {templates.length} pay {templates.length === 1 ? "template" : "templates"} and{" "}
            {rules.length} {rules.length === 1 ? "rule" : "rules"} configured.
            <span className="q">
              {" "}
              Standardize base packages, recurring allowances, and deductions across roles.
            </span>
          </p>
        </div>
        <div style={{ marginTop: 16 }}>
          <BkTabs
            label="Compensation views"
            value={tab}
            onChange={(next) => setTab(next as ActiveTab)}
            items={[
              {
                value: "templates",
                label: "Standard templates",
                count: templates.length,
                icon: "docs",
              },
              {
                value: "rules",
                label: "Allowances and deductions",
                count: rules.length,
                icon: "figure",
              },
            ]}
          />
        </div>
      </div>

      {tab === "templates" ? (
        loadingTemplates ? (
          <div style={{ padding: 24, display: "grid", gap: 12 }}>
            <div className="skeleton" style={{ height: 48 }} />
            <div className="skeleton" style={{ height: 240 }} />
          </div>
        ) : (
          <TableShell
            label="Pay templates"
            foot={
              <TableFoot
                range={`${templates.length} ${templates.length === 1 ? "template" : "templates"}`}
              />
            }
          >
            {templates.length === 0 ? (
              <div className="empty" style={{ padding: "var(--space-48) var(--space-24)" }}>
                <b>No compensation templates yet</b>
                <p className="muted">
                  Create one with New template to standardize salaries across job roles.
                </p>
              </div>
            ) : (
              <table className="table" aria-label="Pay templates">
                <colgroup>
                  <col />
                  <col style={{ width: 150 }} />
                  <col style={{ width: 100 }} />
                  <col style={{ width: 150 }} />
                  <col style={{ width: 120 }} />
                </colgroup>
                <thead>
                  <tr>
                    <th className="fill">Template</th>
                    <th>Employment</th>
                    <th>Currency</th>
                    <th className="num">Base pay</th>
                    <th className="num">Rules</th>
                  </tr>
                </thead>
                <tbody>
                  {templates.map((tpl: CompensationTemplateRecord) => (
                    <tr key={tpl.id}>
                      <td className="fill truncate">
                        <span className="cell-lead">{tpl.name}</span>
                        {tpl.description ? (
                          <span
                            className="sub"
                            style={{ display: "block", fontSize: 12, color: "var(--color-muted)" }}
                          >
                            {tpl.description}
                          </span>
                        ) : null}
                      </td>
                      <td className="muted">
                        {EMPLOYMENT_LABEL[tpl.employmentType ?? "FULL_TIME"] ??
                          tpl.employmentType ??
                          "Full time"}
                      </td>
                      <td className="mono">{tpl.currency}</td>
                      <td className="num mono">{n2(Number(tpl.baseAmount) || 0)}</td>
                      <td className="num mono muted">{tpl.rules?.length ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </TableShell>
        )
      ) : loadingRules ? (
        <div style={{ padding: 24, display: "grid", gap: 12 }}>
          <div className="skeleton" style={{ height: 48 }} />
          <div className="skeleton" style={{ height: 240 }} />
        </div>
      ) : (
        <TableShell
          label="Allowances and deductions"
          foot={
            <TableFoot range={`${rules.length} ${rules.length === 1 ? "rule" : "rules"}`} />
          }
        >
          {rules.length === 0 ? (
            <div className="empty" style={{ padding: "var(--space-48) var(--space-24)" }}>
              <b>No allowance or deduction rules yet</b>
              <p className="muted">Add one with New rule.</p>
            </div>
          ) : (
            <table className="table" aria-label="Allowances and deductions">
              <colgroup>
                <col />
                <col style={{ width: 130 }} />
                <col style={{ width: 150 }} />
                <col style={{ width: 130 }} />
                <col style={{ width: 100 }} />
              </colgroup>
              <thead>
                <tr>
                  <th className="fill">Rule</th>
                  <th>Kind</th>
                  <th className="num">Amount</th>
                  <th>Tax treatment</th>
                  <th>State</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((rule: CompensationRuleRecord) => (
                  <tr key={rule.id}>
                    <td className="fill truncate">
                      <span className="cell-lead">{rule.name}</span>
                    </td>
                    <td className="muted">
                      {rule.type === "ALLOWANCE" ? "Allowance" : "Deduction"}
                    </td>
                    <td className="num mono">
                      {rule.calcMethod === "PERCENT"
                        ? `${Number(rule.value)}% of base`
                        : `${rule.currency || "USD"} ${n2(Number(rule.value) || 0)}`}
                    </td>
                    <td className="muted">{rule.taxable ? "Taxable" : "Non-taxable"}</td>
                    <td>
                      <span
                        className={rule.isActive ? "status status-success" : "status"}
                        style={rule.isActive ? undefined : { color: "var(--color-muted)" }}
                      >
                        {rule.isActive ? "In use" : "Inactive"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </TableShell>
      )}
    </KitPage>
  );

  return (
    <ManagementShell>
      <OwnsChrome>{body}</OwnsChrome>

      <Drawer
        open={templateDrawerOpen}
        onOpenChange={setTemplateDrawerOpen}
        title="New pay template"
        sub="Standard base pay definition for a role."
        footer={
          <>
            <Button onClick={() => setTemplateDrawerOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              icon="check"
              shortcut="Ctrl ↵"
              busy={createTemplateMutation.isPending}
              disabled={!tplName.trim() || createTemplateMutation.isPending}
              onClick={() => createTemplateMutation.mutate()}
            >
              Create template
            </Button>
          </>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 16, padding: "16px 24px" }}>
          <Field label="Template name" htmlFor="ct-name">
            <Input
              id="ct-name"
              placeholder="Junior operator"
              value={tplName}
              onChange={(e) => setTplName(e.target.value)}
            />
          </Field>
          <Field label="Description" htmlFor="ct-desc" optional>
            <Input
              id="ct-desc"
              placeholder="Short summary of role grade"
              value={tplDesc}
              onChange={(e) => setTplDesc(e.target.value)}
            />
          </Field>
          <Field label="Employment type" htmlFor="ct-type">
            <Select id="ct-type" value={tplType} onChange={(e) => setTplType(e.target.value)}>
              <option value="FULL_TIME">Full time</option>
              <option value="PART_TIME">Part time</option>
              <option value="CONTRACT">Contract</option>
              <option value="CASUAL">Casual</option>
            </Select>
          </Field>
          <div style={{ display: "grid", gridTemplateColumns: "120px 1fr", gap: 12 }}>
            <Field label="Currency" htmlFor="ct-curr">
              <Select
                id="ct-curr"
                value={tplCurrency}
                onChange={(e) => setTplCurrency(e.target.value)}
              >
                <option value="USD">USD</option>
                <option value="ZWG">ZWG</option>
              </Select>
            </Field>
            <Field label="Base amount" htmlFor="ct-base">
              <Input
                id="ct-base"
                inputMode="decimal"
                className="font-mono"
                value={tplBase}
                onChange={(e) => setTplBase(e.target.value.replace(/[^\d.]/g, ""))}
              />
            </Field>
          </div>
        </div>
      </Drawer>

      <Drawer
        open={ruleDrawerOpen}
        onOpenChange={setRuleDrawerOpen}
        title="New compensation rule"
        sub="Define a recurring allowance or deduction."
        footer={
          <>
            <Button onClick={() => setRuleDrawerOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              icon="check"
              shortcut="Ctrl ↵"
              busy={createRuleMutation.isPending}
              disabled={!ruleName.trim() || createRuleMutation.isPending}
              onClick={() => createRuleMutation.mutate()}
            >
              Create rule
            </Button>
          </>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 16, padding: "16px 24px" }}>
          <Field label="Rule name" htmlFor="cr-name">
            <Input
              id="cr-name"
              placeholder="Transport allowance"
              value={ruleName}
              onChange={(e) => setRuleName(e.target.value)}
            />
          </Field>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Field label="Kind" htmlFor="cr-type">
              <Select
                id="cr-type"
                value={ruleType}
                onChange={(e) => setRuleType(e.target.value as "ALLOWANCE" | "DEDUCTION")}
              >
                <option value="ALLOWANCE">Allowance (addition)</option>
                <option value="DEDUCTION">Deduction (subtraction)</option>
              </Select>
            </Field>
            <Field label="Calculation" htmlFor="cr-calc">
              <Select
                id="cr-calc"
                value={ruleCalc}
                onChange={(e) => setRuleCalc(e.target.value as "FIXED" | "PERCENT")}
              >
                <option value="FIXED">Fixed amount</option>
                <option value="PERCENT">Percentage of base</option>
              </Select>
            </Field>
          </div>
          <Field label={ruleCalc === "PERCENT" ? "Percentage" : "Amount"} htmlFor="cr-val">
            <Input
              id="cr-val"
              inputMode="decimal"
              className="font-mono"
              value={ruleValue}
              onChange={(e) => setRuleValue(e.target.value.replace(/[^\d.]/g, ""))}
            />
          </Field>
          <Check
            checked={ruleTaxable}
            onCheckedChange={setRuleTaxable}
            label="Taxable for PAYE calculation"
          />
        </div>
      </Drawer>
    </ManagementShell>
  );
}
