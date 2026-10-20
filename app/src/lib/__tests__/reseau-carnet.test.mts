/** Réseau › carnet — lecture des exports de la personne (LinkedIn Connections.csv, Google CSV, vCard).
 * Lu dans le navigateur : seules les colonnes utiles en sortent (nom, entreprise, poste, date, profil LinkedIn, e-mail). `npm test`. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

const I = await import("../reseau/carnet-import");

// Forme réelle de l'export LinkedIn (2025-2026) : trois lignes de notes avant l'en-tête.
const LINKEDIN = [
  "Notes:",
  '"When exporting your connection data, you may notice that some of the email addresses are missing. You will only see email addresses for connections who have allowed their connections to see or download their email address using this setting https://www.linkedin.com/psettings/privacy/email. You can learn more here https://www.linkedin.com/help/linkedin/answer/261"',
  "",
  "First Name,Last Name,URL,Email Address,Company,Position,Connected On",
  "Marc,Dupont,https://www.linkedin.com/in/marcdupont,,Optiver,Trader,12 Mar 2024",
  'Léa,"Martin, PhD",https://www.linkedin.com/in/lea-martin-123/,lea@example.com,"Qube Research & Technologies","Quant Researcher, Equities",03 oct. 2025',
  ",,https://www.linkedin.com/in/sans-nom,,,,01 Jan 2020",
  "Marc,Dupont,https://www.linkedin.com/in/marcdupont,,Optiver,Trader,12 Mar 2024",
].join("\r\n");

describe("carnet : export LinkedIn (Connections.csv)", () => {
  it("lit les colonnes utiles, saute les notes de tête, garde les virgules entre guillemets", () => {
    const r = I.parseCarnet("Connections.csv", "﻿" + LINKEDIN);
    assert.equal(r.source, "linkedin");
    assert.deepEqual(r.rows[0], {
      firstName: "Marc", lastName: "Dupont", name: "Marc Dupont", company: "Optiver", position: "Trader",
      connectedOn: "2024-03-12", linkedinUrl: "https://www.linkedin.com/in/marcdupont", email: null,
    });
    assert.equal(r.rows[1].lastName, "Martin, PhD");
    assert.equal(r.rows[1].company, "Qube Research & Technologies");
    assert.equal(r.rows[1].position, "Quant Researcher, Equities");
    assert.equal(r.rows[1].connectedOn, "2025-10-03");
    assert.equal(r.rows[1].linkedinUrl, "https://www.linkedin.com/in/lea-martin-123");
    assert.equal(r.rows[1].email, "lea@example.com");
  });

  it("une ligne sans nom est ignorée et comptée ; un doublon dans le fichier n'est lu qu'une fois", () => {
    const r = I.parseCarnet("Connections.csv", LINKEDIN);
    assert.equal(r.rows.length, 2);
    assert.equal(r.skipped, 2);
  });
});

describe("carnet : contacts Google (CSV) et vCard", () => {
  it("Google CSV : nom, entreprise, poste, premier e-mail — jamais le téléphone, l'anniversaire ni les notes", () => {
    const csv = [
      "First Name,Middle Name,Last Name,Phonetic First Name,Nickname,Organization Name,Organization Title,Birthday,Notes,Labels,E-mail 1 - Label,E-mail 1 - Value,Phone 1 - Label,Phone 1 - Value",
      'Sabrina,,Mamoun,,,QRT,Analyst,1999-05-02,"amie de Léa, rencontrée à Strasbourg",* myContacts,* Home,sabrina@example.com,Mobile,+33 6 00 00 00 00',
    ].join("\n");
    const r = I.parseCarnet("contacts.csv", csv);
    assert.equal(r.source, "google");
    assert.deepEqual(r.rows, [
      { firstName: "Sabrina", lastName: "Mamoun", name: "Sabrina Mamoun", company: "QRT", position: "Analyst", connectedOn: null, linkedinUrl: null, email: "sabrina@example.com" },
    ]);
    assert.doesNotMatch(JSON.stringify(r), /\+33|1999|Strasbourg|myContacts/);
  });

  it("vCard (Google, Apple) : FN, N, ORG, TITLE, EMAIL, et le profil LinkedIn s'il est en URL", () => {
    const vcf = [
      "BEGIN:VCARD", "VERSION:3.0", "FN:Noé Lévy", "N:Lévy;Noé;;;", "ORG:Jane Street;Trading", "TITLE:Quant\\, Options",
      "item1.EMAIL;TYPE=INTERNET:noe@example.com", "TEL;TYPE=CELL:+41 79 000 00 00", "URL:https://ch.linkedin.com/in/noelevy/",
      "NOTE:cousin de Marc", "END:VCARD",
      "BEGIN:VCARD", "VERSION:2.1", "N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Mart=C3=AFn;Zo=C3=A9;;;", "ORG:Optiver", "END:VCARD",
    ].join("\r\n");
    const r = I.parseCarnet("contacts.vcf", vcf);
    assert.equal(r.source, "vcard");
    assert.deepEqual(r.rows[0], {
      firstName: "Noé", lastName: "Lévy", name: "Noé Lévy", company: "Jane Street", position: "Quant, Options",
      connectedOn: null, linkedinUrl: "https://www.linkedin.com/in/noelevy", email: "noe@example.com",
    });
    assert.equal(r.rows[1].name, "Zoé Martïn");
    assert.doesNotMatch(JSON.stringify(r), /\+41|cousin/);
  });

  it("un fichier qui n'est ni l'un ni l'autre est refusé avec une raison", () => {
    const r = I.parseCarnet("budget.csv", "date,montant\n2026-10-01,12");
    assert.equal(r.source, null);
    assert.equal(r.rows.length, 0);
    assert.match(r.error ?? "", /LinkedIn|Google|vCard/);
  });
});

describe("carnet : ce qui entre en base", () => {
  it("un profil qui n'est pas une adresse https de LinkedIn n'est jamais gardé (lien cliquable)", () => {
    assert.equal(I.linkedinProfileUrl("javascript:alert(1)"), null);
    assert.equal(I.linkedinProfileUrl("https://evil.example/in/marc"), null);
    assert.equal(I.linkedinProfileUrl("http://www.linkedin.com/in/Marc-Dupont?trk=x"), "https://www.linkedin.com/in/marc-dupont");
    assert.equal(I.linkedinProfileUrl("https://www.linkedin.com/company/optiver"), null);
  });

  it("le serveur relit tout : clés connues seulement, longueurs bornées, nom obligatoire", () => {
    const rows = I.cleanCarnetRows([
      { firstName: "A".repeat(500), lastName: "B", company: "C", position: null, connectedOn: "2024-02-30", linkedinUrl: "x", email: "pas un e-mail", phone: "+33" },
      { firstName: "", lastName: "", company: "Optiver" },
      "n'importe quoi",
    ]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].firstName?.length, 120);
    assert.equal(rows[0].connectedOn, null);
    assert.equal(rows[0].linkedinUrl, null);
    assert.equal(rows[0].email, null);
    assert.deepEqual(Object.keys(rows[0]).sort(), ["company", "connectedOn", "email", "firstName", "lastName", "linkedinUrl", "name", "position"]);
  });
});

describe("carnet : vCard réelle", () => {
  it("une photo en base64 qui finit par « = » n'avale pas la fin de la carte (seul le quoted-printable se recolle)", () => {
    const vcf = [
      "BEGIN:VCARD", "VERSION:3.0", "FN:Ana Ruiz", "N:Ruiz;Ana;;;", "ORG:Optiver",
      "PHOTO;ENCODING=b;TYPE=JPEG:/9j/4AAQSkZJRgABAQAAAQABAAD==",
      "END:VCARD",
      "BEGIN:VCARD", "VERSION:2.1", "N;ENCODING=QUOTED-PRINTABLE:L=C3=A9vy;No=",
      "=C3=A9;;;", "ORG:Jane Street", "END:VCARD",
    ].join("\r\n");
    const r = I.parseCarnet("contacts.vcf", vcf);
    assert.deepEqual(r.rows.map((x) => [x.name, x.company]), [["Ana Ruiz", "Optiver"], ["Noé Lévy", "Jane Street"]]);
  });
});
