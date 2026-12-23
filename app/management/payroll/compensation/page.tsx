"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { BooksLoading } from "@/components/books/books-state";
import {
  Amt,
  BkEmpty,
  BkFinding,
  BkPage,
  BkScroll,
  BkTabs,
  BkTools,
  St,
  Worksheet,
  type WsColumn,
} from "@/components/books/ui";
import {
  Button,
  Check,
  Drawer,
  Field,
  Icon,
  Input,
  Select,
  Switch,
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

export default function PayrollCompensationSettingsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [tab, setTab] = React.useState<ActiveTab>("templates");
  const [search, setSearch] = React.useState("");

  // Template drawer state
  const [templateDrawerOpen, setTemplateDrawerOpen] = React.useState(false);
  const [editingTemplate, setEditingTemplate] = React.useState<CompensationTemplateRecord | null>(
    null,
  );
  const [tplName, setTplName] = React.useState("");
  const [tplDesc, setTplDesc] = React.useState("");
  const [tplBase, setTplBase] = React.useState("1000");
  const [tplCurrency, setTplCurrency] = React.useState("USD");
  const [tplType, setTplType] = React.useState<string>("FULL_TIME");
  const [tplActive, setTplActive] = React.useState(true);

  // Rule drawer state
  const [ruleDrawerOpen, setRuleDrawerOpen] = React.useState(false);
  const [editingRule, setEditingRule] = React.useState<CompensationRuleRecord | null>(null);
  const [ruleName, setRuleName] = React.useState("");
  const [ruleType, setRuleType] = React.useState<"ALLOWANCE" | "DEDUCTION">("ALLOWANCE");
  const [ruleCalc, setRuleCalc] = React.useState<"FIXED" | "PERCENT">("FIXED");
  const [ruleCurrency, setRuleCurrency] = React.useState("USD");
  const [ruleValue, setRuleValue] = React.useState("100");
  const [ruleTaxable, setRuleTaxable] = React.useState(true);
  const [ruleActive, setRuleActive] = React.useState(true);

  const { data: templatesData, isLoading: loadingTemplates } = useQuery({
    queryKey: ["compensation-templates"],
    queryFn: () => fetchCompensationTemplates({ limit: 100 }),
  });
  const templates = React.useMemo(() => templatesData?.data ?? [], [templatesData]);

  const { data: rulesData, isLoading: loadingRules } = useQuery({
    queryKey: ["compensation-rules"],
    queryFn: () => fetchCompensationRules({ limit: 100 }),
  });
  const rules = React.useMemo(() => rulesData?.data ?? [], [rulesData]);

  const filteredTemplates = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return q
      ? templates.filter(
          (t) =>
            t.name.toLowerCase().includes(q) ||
            (t.description ?? "").toLowerCase().includes(q) ||
            t.currency.toLowerCase().includes(q),
        )
      : templates;
  }, [templates, search]);

  const filteredRules = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return q
      ? rules.filter(
          (r) =>
            r.name.toLowerCase().includes(q) ||
            r.type.toLowerCase().includes(q) ||
            (r.currency ?? "").toLowerCase().includes(q),
        )
      : rules;
  }, [rules, search]);

  const openNewTemplate = () => {
    setEditingTemplate(null);
    setTplName("");
    setTplDesc("");
    setTplBase("1000");
    setTplCurrency("USD");
    setTplType("FULL_TIME");
    setTplActive(true);
    setTemplateDrawerOpen(true);
  };

  const openEditTemplate = (tpl: CompensationTemplateRecord) => {
    setEditingTemplate(tpl);
    setTplName(tpl.name);
    setTplDesc(tpl.description ?? "");
    setTplBase(String(tpl.baseAmount ?? 0));
    setTplCurrency(tpl.currency || "USD");
    setTplType(tpl.employmentType || "FULL_TIME");
    setTplActive(tpl.isActive ?? true);
    setTemplateDrawerOpen(true);
  };

  const openNewRule = () => {
    setEditingRule(null);
    setRuleName("");
    setRuleType("ALLOWANCE");
    setRuleCalc("FIXED");
    setRuleCurrency("USD");
    setRuleValue("100");
    setRuleTaxable(true);
    setRuleActive(true);
    setRuleDrawerOpen(true);
  };

  const openEditRule = (rule: CompensationRuleRecord) => {
    setEditingRule(rule);
    setRuleName(rule.name);
    setRuleType(rule.type === "DEDUCTION" ? "DEDUCTION" : "ALLOWANCE");
    setRuleCalc(rule.calcMethod === "PERCENT" ? "PERCENT" : "FIXED");
    setRuleCurrency(rule.currency || "USD");
    setRuleValue(String(rule.value ?? 0));
    setRuleTaxable(Boolean(rule.taxable));
    setRuleActive(Boolean(rule.isActive));
    setRuleDrawerOpen(true);
  };

  const saveTemplateMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: tplName.trim(),
        description: tplDesc.trim() || null,
        baseAmount: parseFloat(tplBase) || 0,
        currency: tplCurrency,
        employmentType: tplType,
        isActive: tplActive,
      };
      return editingTemplate
        ? fetchJson(`/api/compensation/templates/${editingTemplate.id}`, {
            method: "PATCH",
            body: JSON.stringify(payload),
          })
        : fetchJson("/api/compensation/templates", {
            method: "POST",
            body: JSON.stringify(payload),
          });
    },
    onSuccess: () => {
      toast({
        title: editingTemplate ? "Pay template updated" : "Pay template added",
        variant: "success",
      });
      setTemplateDrawerOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["compensation-templates"] });
    },
    onError: (err) => {
      toast({
        title: "Could not save template",
        description: getApiErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const saveRuleMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: ruleName.trim(),
        type: ruleType,
        calcMethod: ruleCalc,
        value: parseFloat(ruleValue) || 0,
        taxable: ruleTaxable,
        currency: ruleCurrency,
        isActive: ruleActive,
      };
      return editingRule
        ? fetchJson(`/api/compensation/rules/${editingRule.id}`, {
            method: "PATCH",
            body: JSON.stringify(payload),
          })
        : fetchJson("/api/compensation/rules", {
            method: "POST",
            body: JSON.stringify(payload),
          });
    },
    onSuccess: () => {
      toast({
        title: editingRule ? "Rule updated" : "Rule added",
        variant: "success",
      });
      setRuleDrawerOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["compensation-rules"] });
    },
    onError: (err) => {
      toast({
        title: "Could not save rule",
        description: getApiErrorMessage(err),
        variant: "destructive",
      });
    },
  });

  const templateColumns: Array<WsColumn<CompensationTemplateRecord>> = [
    {
      key: "name",
      head: "Template",
      cell: (tpl) => (
        <>
          {tpl.name}
          {tpl.description ? <span className="muted"> {tpl.description}</span> : null}
        </>
      ),
    },
    {
      key: "employment",
      head: "Employment",
      className: "muted",
      cell: (tpl) =>
        EMPLOYMENT_LABEL[tpl.employmentType ?? "FULL_TIME"] ?? tpl.employmentType ?? "Full time",
    },
    { key: "currency", head: "Currency", className: "mono muted", cell: (tpl) => tpl.currency },
    {
      key: "base",
      head: "Base pay",
      right: true,
      cell: (tpl) => <Amt value={Number(tpl.baseAmount) || 0} currency={tpl.currency} />,
    },
    {
      key: "rules",
      head: "Rules",
      right: true,
      className: "mono muted",
      cell: (tpl) => tpl.rules?.length ?? 0,
    },
    {
      key: "state",
      head: "State",
      cell: (tpl) => (
        <St tone={tpl.isActive !== false ? "done" : "void"}>
          {tpl.isActive !== false ? "In use" : "Inactive"}
        </St>
      ),
    },
  ];

  const ruleColumns: Array<WsColumn<CompensationRuleRecord>> = [
    { key: "name", head: "Rule", cell: (rule) => rule.name },
    {
      key: "kind",
      head: "Kind",
      className: "muted",
      cell: (rule) => (rule.type === "ALLOWANCE" ? "Allowance" : "Deduction"),
    },
    {
      key: "currency",
      head: "Currency",
      className: "mono muted",
      cell: (rule) => rule.currency || "USD",
    },
    {
      key: "value",
      head: "Amount",
      right: true,
      cell: (rule) =>
        rule.calcMethod === "PERCENT" ? (
          <span className="mono">{Number(rule.value)}% of base</span>
        ) : (
          <Amt value={Number(rule.value) || 0} currency={rule.currency || "USD"} />
        ),
    },
    {
      key: "taxable",
      head: "Tax",
      className: "muted",
      cell: (rule) => (rule.taxable ? "Taxable" : "Non-taxable"),
    },
    {
      key: "state",
      head: "State",
      cell: (rule) => (
        <St tone={rule.isActive ? "done" : "void"}>{rule.isActive ? "In use" : "Inactive"}</St>
      ),
    },
  ];

  const body = (
    <KitPage
      title="Compensation rules"
      mark={<Icon name="payments" />}
      flush
      actions={
        tab === "templates" ? (
          <Button variant="primary" icon="plus" shortcut="N" onClick={openNewTemplate}>
            New template
          </Button>
        ) : (
          <Button variant="primary" icon="plus" shortcut="N" onClick={openNewRule}>
            New rule
          </Button>
        )
      }
    >
      <BkPage screen="compensation-rules" scroll={false}>
        <BkFinding
          fact={`${templates.length} pay ${templates.length === 1 ? "template" : "templates"} and ${rules.length} ${rules.length === 1 ? "rule" : "rules"} configured.`}
          rest="Click any row to edit base packages, allowances, or deductions in USD or ZWG."
        />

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

        <BkTools
          find={tab === "templates" ? "Search templates" : "Search rules"}
          query={search}
          onFind={setSearch}
          count={tab === "templates" ? filteredTemplates.length : filteredRules.length}
        />

        <BkScroll>
          {tab === "templates" ? (
            loadingTemplates ? (
              <BooksLoading />
            ) : (
              <Worksheet
                label="pay templates"
                rows={filteredTemplates}
                rowKey={(tpl) => tpl.id}
                columns={templateColumns}
                onOpen={openEditTemplate}
                empty={
                  <BkEmpty action={<Button onClick={openNewTemplate}>New template</Button>}>
                    No compensation templates configured.
                  </BkEmpty>
                }
              />
            )
          ) : loadingRules ? (
            <BooksLoading />
          ) : (
            <Worksheet
              label="compensation rules"
              rows={filteredRules}
              rowKey={(rule) => rule.id}
              columns={ruleColumns}
              onOpen={openEditRule}
              empty={
                <BkEmpty action={<Button onClick={openNewRule}>New rule</Button>}>
                  No allowance or deduction rules configured.
                </BkEmpty>
              }
            />
          )}
        </BkScroll>
      </BkPage>
    </KitPage>
  );

  return (
    <ManagementShell>
      <OwnsChrome>{body}</OwnsChrome>

      <Drawer
        open={templateDrawerOpen}
        onOpenChange={setTemplateDrawerOpen}
        title={editingTemplate ? `Edit ${editingTemplate.name}` : "New pay template"}
        sub="Standard base pay definition for a role."
        footer={
          <>
            <Button onClick={() => setTemplateDrawerOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              icon="check"
              shortcut="Ctrl ↵"
              busy={saveTemplateMutation.isPending}
              disabled={!tplName.trim() || saveTemplateMutation.isPending}
              onClick={() => saveTemplateMutation.mutate()}
            >
              {editingTemplate ? "Save changes" : "Create template"}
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
          <div className="field-row">
            <Field label="Currency" htmlFor="ct-curr">
              <Select
                id="ct-curr"
                value={tplCurrency}
                onChange={(e) => setTplCurrency(e.target.value)}
              >
                <option value="USD">US dollars (USD)</option>
                <option value="ZWG">Zimbabwe Gold (ZWG / ZiG)</option>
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
          {editingTemplate ? (
            <Switch checked={tplActive} onCheckedChange={setTplActive} label="Template in use" />
          ) : null}
        </div>
      </Drawer>

      <Drawer
        open={ruleDrawerOpen}
        onOpenChange={setRuleDrawerOpen}
        title={editingRule ? `Edit ${editingRule.name}` : "New compensation rule"}
        sub="Define a recurring allowance or deduction."
        footer={
          <>
            <Button onClick={() => setRuleDrawerOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              icon="check"
              shortcut="Ctrl ↵"
              busy={saveRuleMutation.isPending}
              disabled={!ruleName.trim() || saveRuleMutation.isPending}
              onClick={() => saveRuleMutation.mutate()}
            >
              {editingRule ? "Save changes" : "Create rule"}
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
          <div className="field-row">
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
          <div className="field-row">
            <Field label="Currency" htmlFor="cr-curr">
              <Select
                id="cr-curr"
                value={ruleCurrency}
                onChange={(e) => setRuleCurrency(e.target.value)}
              >
                <option value="USD">US dollars (USD)</option>
                <option value="ZWG">Zimbabwe Gold (ZWG / ZiG)</option>
              </Select>
            </Field>
            <Field label={ruleCalc === "PERCENT" ? "Percentage (%)" : "Amount"} htmlFor="cr-val">
              <Input
                id="cr-val"
                inputMode="decimal"
                className="font-mono"
                value={ruleValue}
                onChange={(e) => setRuleValue(e.target.value.replace(/[^\d.]/g, ""))}
              />
            </Field>
          </div>
          <Check
            checked={ruleTaxable}
            onCheckedChange={setRuleTaxable}
            label="Taxable for PAYE calculation"
          />
          {editingRule ? (
            <Switch checked={ruleActive} onCheckedChange={setRuleActive} label="Rule in use" />
          ) : null}
        </div>
      </Drawer>
    </ManagementShell>
  );
}
