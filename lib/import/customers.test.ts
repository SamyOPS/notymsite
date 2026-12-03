import { describe, expect, it } from "vitest";
import {
  buildCustomerImport,
  cleanAddress,
  erpCodesFromNotes,
  formatPhone,
  readErpCustomerRows,
} from "./customers";

const header =
  "Code,Société,Nom,Prénom,Group,Code Postal,Ville,Coordonnées: Telephone 1,Adresse de facturation: 1,Information Société: No Siret,No TVA Intracom,Contact: Téléphone";

// Numéros fictifs mais valides (clés de Luhn et de TVA correctes).
const plan = (...lines: string[]) => buildCustomerImport(readErpCustomerRows([header, ...lines].join("\r\n")));

describe("import des clients dans la facturation", () => {
  it("téléphone et adresse remis en forme", () => {
    expect(formatPhone("07.61.96.07.86")).toBe("07 61 96 07 86");
    expect(formatPhone("0781017990")).toBe("07 81 01 79 90");
    expect(formatPhone("01234567")).toBe("01234567");
    expect(cleanAddress("1 PLACE CANTREL, 60250 MOUY", "60250")).toBe("1 PLACE CANTREL");
    expect(cleanAddress("12 AVENUE DES PEUPLIERS 60200 COMPIEGNE", "60200")).toBe("12 AVENUE DES PEUPLIERS");
    expect(cleanAddress("54 AVENUE DE PICARDIE,", "60000")).toBe("54 AVENUE DE PICARDIE");
    expect(cleanAddress("26-28, 26 AVENUE MARC  SANGNIER", "92390")).toBe("26-28, 26 AVENUE MARC SANGNIER");
  });

  it("professionnel : SIREN tiré du SIRET, TVA, contact, code ERP dans les notes", () => {
    const { customers } = plan(
      "CL00010,EPICERIE TEST,DUPONT,Marie,CLIENTS,60100,CREIL,07.61.96.07.86,\"3 RUE DES LILAS, 60100 CREIL\",123 456 782 00002,fr11 123 456 782,",
    );
    expect(customers).toHaveLength(1);
    expect(customers[0]!.customer).toEqual({
      kind: "company",
      name: "EPICERIE TEST",
      contact_name: "Marie DUPONT",
      email: "",
      phone: "07 61 96 07 86",
      address_line: "3 RUE DES LILAS",
      postal_code: "60100",
      city: "CREIL",
      country: "France",
      siren: "123456782",
      vat_number: "FR11123456782",
      notes: "Code ERP : CL00010\nGroupe ERP : CLIENTS\nSIRET dans l'export : 123 456 782 00002",
    });
    expect(customers[0]!.remarks).toEqual([]);
    expect(erpCodesFromNotes(customers[0]!.customer.notes)).toEqual(["CL00010"]);
  });

  it("rien d'inventé : valeurs douteuses non reprises mais gardées dans les notes", () => {
    const { customers } = plan(
      // SIRET tronqué, mais n° de TVA valide : SIREN repris de la TVA.
      "CL00020,A,,,CLIENTS,60100,CREIL,,,111 111 11,FR44111111118,",
      // TVA saisie sans préfixe (c'est un SIRET) : non reprise.
      "CL00021,B,,,GROSSISTE,25400,EXINCOURT,,,222 222 226 00003,22222222600003,",
      // Clé de SIREN fausse ; code postal et ville inversés.
      "CL00022,C,,,CLIENTS,CREIL,60100,,,123 456 789 00007,,",
    );
    const [a, b, c] = customers.map((x) => x.customer);
    expect(a).toMatchObject({ siren: "111111118", vat_number: "FR44111111118" });
    expect(customers[0]!.remarks).toEqual(["SIRET incomplet « 111 111 11 » : SIREN non repris", "SIREN repris du n° de TVA"]);
    expect(b).toMatchObject({ siren: "222222226", vat_number: "" });
    expect(b!.notes).toContain("N° de TVA dans l'export (non repris) : 22222222600003");
    expect(c).toMatchObject({ siren: "", postal_code: "60100", city: "CREIL" });
    expect(customers[2]!.remarks).toEqual([
      "code postal et ville inversés dans l'export (corrigé)",
      "SIREN 123456789 invalide (clé de contrôle) : non repris",
    ]);
  });

  it("client étranger : pays tiré du n° de TVA, pas de SIREN", () => {
    const { customers } = plan("CL00030,Alfa Srls,,,GROSSISTE,24040,VERDELLINO,,Corso Europa 17 ,048 322 801 60,IT04832280160,");
    expect(customers[0]!.customer).toMatchObject({ country: "Italie", siren: "", vat_number: "IT04832280160" });
    expect(customers[0]!.customer.notes).toContain("Identifiant d'entreprise dans l'export : 048 322 801 60");
  });

  it("particulier sans raison sociale, fournisseurs et compte de test écartés", () => {
    const { customers, skipped } = plan(
      "CL00001,INFOCONCEPT - compte de test et formation,,,CLIENTS,95190,GOUSSAINVILLE,,,,,",
      "CL00002,GROSSISTE AMONT,,,FOURNISSEURS,95190,GOUSSAINVILLE,,,,,",
      "CL00040,,MARTIN,Caroline,CLIENTS,60660,CIRES LES MELLO,,,,,",
    );
    expect(skipped.map((s) => [s.code, s.reason])).toEqual([
      ["CL00001", "compte de test"],
      ["CL00002", "groupe FOURNISSEURS"],
    ]);
    expect(customers[0]!.customer).toMatchObject({ kind: "individual", name: "Caroline MARTIN", contact_name: "" });
  });

  it("lignes identiques fusionnées ; même SIREN signalé sans fusion", () => {
    const line = (code: string, name: string) => `${code},${name},,,CLIENTS,75013,PARIS,01.43.43.24.55,2 RUE DE PATAY,123 456 782 00002,FR11123456782,`;
    const { customers } = plan(line("CL00050", "SARL SAFRAN"), line("CL00051", "SARL SAFRAN"), line("CL00052", "SAFRAN BIS"));
    expect(customers).toHaveLength(2);
    expect(customers[0]!.codes).toEqual(["CL00050", "CL00051"]);
    expect(erpCodesFromNotes(customers[0]!.customer.notes)).toEqual(["CL00050", "CL00051"]);
    expect(customers[1]!.remarks).toEqual(["même SIREN que CL00050 SARL SAFRAN"]);
  });

  it("colonnes obligatoires", () => {
    expect(() => readErpCustomerRows("Code,Société\nCL1,A")).toThrow("Nom");
  });
});
