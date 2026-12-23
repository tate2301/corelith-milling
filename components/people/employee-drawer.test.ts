import { describe, expect, it } from "vitest";

import { employeeRequestBody, type EmployeeDrawerForm } from "./employee-drawer";

const form = (over: Partial<EmployeeDrawerForm> = {}): EmployeeDrawerForm => ({
  name: "Ruva Moyo",
  phone: "+263771234567",
  email: "",
  nationalIdNumber: "",
  passportPhotoUrl: "https://corelith.app/assets/placeholder-avatar.png",
  dateOfBirth: "",
  hasDisability: false,
  nextOfKinName: "Ruva Moyo",
  nextOfKinPhone: "+263771234567",
  villageOfOrigin: "Harare",
  jobTitle: "",
  position: "MANAGER",
  departmentId: "",
  gradeId: "",
  supervisorId: "",
  employmentType: "FULL_TIME",
  hireDate: "2026-12-05",
  defaultCurrency: "USD",
  isActive: true,
  taxNumber: "",
  nssaNumber: "",
  taxStatus: "STANDARD",
  payoutMethod: "CASH",
  bankName: "",
  bankAccountNumber: "",
  bankBranchCode: "",
  mobileMoneyProvider: "EcoCash",
  mobileMoneyNumber: "",
  compensationTemplateId: "",
  monthlyAmount: "",
  ...over,
});

describe("the employee request body", () => {
  it("leaves out every field a new employee left empty, so the API does not refuse it", () => {
    const body = employeeRequestBody(form(), false);
    for (const key of ["nationalIdNumber", "departmentId", "gradeId", "supervisorId", "compensationTemplateId", "email"]) expect(body, key).not.toHaveProperty(key);
    expect(body).toMatchObject({ name: "Ruva Moyo", phone: "+263771234567", position: "MANAGER", employmentType: "FULL_TIME", hireDate: "2026-12-05", isActive: true });
  });

  it("keeps what was filled in", () => {
    const id = "6f2c0f8e-3d0b-4c9a-9a57-0a6f6f3a9b11";
    expect(employeeRequestBody(form({ departmentId: id, nationalIdNumber: "63-123456-X-78" }), false)).toMatchObject({ departmentId: id, nationalIdNumber: "63-123456-X-78" });
  });

  it("clears the fields an edit may clear with null, and leaves the rest out", () => {
    const body = employeeRequestBody(form({ mobileMoneyProvider: "" }), true);
    expect(body).toMatchObject({
      nationalIdNumber: null,
      departmentId: null,
      gradeId: null,
      supervisorId: null,
      jobTitle: null,
      taxNumber: null,
      nssaNumber: null,
      bankName: null,
      bankAccountNumber: null,
      bankBranchCode: null,
      mobileMoneyProvider: null,
      mobileMoneyNumber: null,
    });
    expect(body).not.toHaveProperty("compensationTemplateId");
    expect(body).not.toHaveProperty("email");
  });

  it("handles statutory, banking, and monthlyAmount fields correctly", () => {
    const body = employeeRequestBody(
      form({
        jobTitle: "Senior Lead",
        taxNumber: "200123456",
        nssaNumber: "1234567A",
        taxStatus: "STANDARD",
        bankName: "Stanbic Bank",
        bankAccountNumber: "9140001234",
        bankBranchCode: "02102",
        monthlyAmount: "1500.50",
      }),
      false,
    );

    expect(body).toMatchObject({
      jobTitle: "Senior Lead",
      taxNumber: "200123456",
      nssaNumber: "1234567A",
      taxStatus: "STANDARD",
      bankName: "Stanbic Bank",
      bankAccountNumber: "9140001234",
      bankBranchCode: "02102",
      monthlyAmount: 1500.5,
    });
  });
});
