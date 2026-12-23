"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ManagementShell } from "@/components/settings/management-shell";
import {
  Button,
  Drawer,
  DrawerSection,
  Field,
  Input,
  Select,
} from "@/components/core";
import { BooksLoading } from "@/components/books/books-state";
import { useToast } from "@/components/ui/use-toast";
import { fetchJson, getApiErrorMessage } from "@/lib/api-client";
import {
  fetchCompensationRules,
  fetchCompensationTemplates,
  type CompensationRuleRecord,
  type CompensationTemplateRecord,
} from "@/lib/api";

type ActiveTab = "templates" | "rules";

export default function PayrollCompensationSettingsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [tab, setTab] = React.useState<ActiveTab>("templates");

  // Template drawer state
  const [templateDrawerOpen, setTemplateDrawerOpen] = React.useState(false);
  const [tplName, setTplName] = React.useState("");
  const [tplDesc, setTplDesc] = React.useState("");
  const [tplBase, setTplBase] = React.useState("1000");
  const [tplCurrency, setTplCurrency] = React.useState("USD");
  const [tplType, setTplType] = React.useState<string>("FULL_TIME");

  // Rule drawer state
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
    mutationFn: async () => {
      return fetchJson("/api/compensation/templates", {
        method: "POST",
        body: JSON.stringify({
          name: tplName.trim(),
          description: tplDesc.trim() || undefined,
          baseAmount: parseFloat(tplBase) || 0,
          currency: tplCurrency,
          employmentType: tplType,
          isActive: true,
        }),
      });
    },
    onSuccess: () => {
      toast({ title: "Pay template created", variant: "success" });
      setTemplateDrawerOpen(false);
      setTplName("");
      setTplDesc("");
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
    mutationFn: async () => {
      return fetchJson("/api/compensation/rules", {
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
      });
    },
    onSuccess: () => {
      toast({ title: "Rule created", variant: "success" });
      setRuleDrawerOpen(false);
      setRuleName("");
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

  return (
    <ManagementShell
      title="Pay templates & rules"
      actions={
        tab === "templates" ? (
          <Button variant="primary" onClick={() => setTemplateDrawerOpen(true)}>
            New template
          </Button>
        ) : (
          <Button variant="primary" onClick={() => setRuleDrawerOpen(true)}>
            New rule
          </Button>
        )
      }
    >
      <div className="p-6 max-w-5xl space-y-6">
        <header className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Pay templates & calculation rules
          </h1>
          <p className="text-sm text-muted-foreground">
            Master definitions for base pay packages, allowances, and statutory-adjacent deductions.
          </p>
        </header>

        <div className="flex border-b border-border space-x-6">
          <button
            type="button"
            className={`pb-3 text-sm font-medium border-b-2 transition-colors ${
              tab === "templates"
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
            onClick={() => setTab("templates")}
          >
            Standard templates ({templates.length})
          </button>
          <button
            type="button"
            className={`pb-3 text-sm font-medium border-b-2 transition-colors ${
              tab === "rules"
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
            onClick={() => setTab("rules")}
          >
            Allowances & deductions ({rules.length})
          </button>
        </div>

        {tab === "templates" ? (
          loadingTemplates ? (
            <BooksLoading />
          ) : templates.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground border border-dashed rounded-lg">
              No compensation templates found. Create one to standardize salaries across job roles.
            </div>
          ) : (
            <div className="border rounded-md divide-y divide-border">
              {templates.map((tpl: CompensationTemplateRecord) => (
                <div key={tpl.id} className="p-4 flex items-center justify-between">
                  <div className="space-y-1">
                    <div className="font-medium text-foreground">{tpl.name}</div>
                    {tpl.description && (
                      <p className="text-sm text-muted-foreground">{tpl.description}</p>
                    )}
                    <div className="text-sm text-muted-foreground flex gap-2">
                      <span>{tpl.employmentType ?? "Full time"}</span>
                      <span>·</span>
                      <span className="font-mono">
                        {tpl.currency} {Number(tpl.baseAmount).toFixed(2)} base
                      </span>
                    </div>
                  </div>
                  <div className="text-sm text-muted-foreground">
                    {tpl.rules?.length ?? 0} rules attached
                  </div>
                </div>
              ))}
            </div>
          )
        ) : loadingRules ? (
          <BooksLoading />
        ) : rules.length === 0 ? (
          <div className="py-12 text-center text-sm text-muted-foreground border border-dashed rounded-lg">
            No allowance or deduction rules found.
          </div>
        ) : (
          <div className="border rounded-md divide-y divide-border">
            {rules.map((rule: CompensationRuleRecord) => (
              <div key={rule.id} className="p-4 flex items-center justify-between">
                <div className="space-y-1">
                  <div className="font-medium text-foreground flex items-center gap-2">
                    <span>{rule.name}</span>
                    <span
                      className={`px-1.5 py-0.5 text-sm uppercase font-semibold rounded ${
                        rule.type === "ALLOWANCE"
                          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400"
                          : "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400"
                      }`}
                    >
                      {rule.type}
                    </span>
                  </div>
                  <div className="text-sm text-muted-foreground flex gap-2">
                    <span>
                      {rule.calcMethod === "PERCENT"
                        ? `${rule.value}% of base`
                        : `$${Number(rule.value).toFixed(2)} fixed`}
                    </span>
                    <span>·</span>
                    <span>{rule.taxable ? "Taxable" : "Non-taxable"}</span>
                  </div>
                </div>
                <div className="text-sm text-muted-foreground">
                  {rule.isActive ? "Active" : "Inactive"}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <Drawer
        open={templateDrawerOpen}
        onOpenChange={setTemplateDrawerOpen}
        title="New compensation template"
        sub="Standard base pay definition for a role"
      >
        <div className="space-y-4 p-4">
          <DrawerSection title="Template details">
            <Field label="Template name">
              <Input
                placeholder="e.g. Junior Operator"
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
              />
            </Field>
            <Field label="Description">
              <Input
                placeholder="Short summary of role grade"
                value={tplDesc}
                onChange={(e) => setTplDesc(e.target.value)}
              />
            </Field>
            <Field label="Employment type">
              <Select value={tplType} onChange={(e) => setTplType(e.target.value)}>
                <option value="FULL_TIME">Full-time</option>
                <option value="PART_TIME">Part-time</option>
                <option value="CONTRACT">Contract</option>
                <option value="CASUAL">Casual</option>
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Currency">
                <Select value={tplCurrency} onChange={(e) => setTplCurrency(e.target.value)}>
                  <option value="USD">USD</option>
                  <option value="ZWG">ZWG</option>
                </Select>
              </Field>
              <Field label="Base amount">
                <Input
                  type="number"
                  value={tplBase}
                  onChange={(e) => setTplBase(e.target.value)}
                />
              </Field>
            </div>
          </DrawerSection>
          <div className="pt-4 flex justify-end gap-2">
            <Button variant="quiet" onClick={() => setTemplateDrawerOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => createTemplateMutation.mutate()}
              disabled={!tplName.trim() || createTemplateMutation.isPending}
            >
              {createTemplateMutation.isPending ? "Creating..." : "Create template"}
            </Button>
          </div>
        </div>
      </Drawer>

      <Drawer
        open={ruleDrawerOpen}
        onOpenChange={setRuleDrawerOpen}
        title="New allowance / deduction rule"
        sub="Define a recurring calculation rule"
      >
        <div className="space-y-4 p-4">
          <DrawerSection title="Rule details">
            <Field label="Rule name">
              <Input
                placeholder="e.g. Transport Allowance"
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Rule type">
                <Select
                  value={ruleType}
                  onChange={(e) => setRuleType(e.target.value as "ALLOWANCE" | "DEDUCTION")}
                >
                  <option value="ALLOWANCE">Allowance (Addition)</option>
                  <option value="DEDUCTION">Deduction (Subtraction)</option>
                </Select>
              </Field>
              <Field label="Calculation method">
                <Select
                  value={ruleCalc}
                  onChange={(e) => setRuleCalc(e.target.value as "FIXED" | "PERCENT")}
                >
                  <option value="FIXED">Fixed amount</option>
                  <option value="PERCENT">Percentage of base</option>
                </Select>
              </Field>
            </div>
            <Field label="Value">
              <Input
                type="number"
                value={ruleValue}
                onChange={(e) => setRuleValue(e.target.value)}
              />
            </Field>
            <label className="flex items-center gap-2 cursor-pointer pt-1">
              <input
                type="checkbox"
                className="rounded border-border text-primary"
                checked={ruleTaxable}
                onChange={(e) => setRuleTaxable(e.target.checked)}
              />
              <span className="text-sm text-foreground">Taxable for PAYE calculation</span>
            </label>
          </DrawerSection>
          <div className="pt-4 flex justify-end gap-2">
            <Button variant="quiet" onClick={() => setRuleDrawerOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => createRuleMutation.mutate()}
              disabled={!ruleName.trim() || createRuleMutation.isPending}
            >
              {createRuleMutation.isPending ? "Creating..." : "Create rule"}
            </Button>
          </div>
        </div>
      </Drawer>
    </ManagementShell>
  );
}
