import type { Metadata } from "next";
import { SettingsForm } from "@/components/settings/settings-form";

export const metadata: Metadata = { title: "Réglages" };

export default function ReglagesPage() {
  return <SettingsForm />;
}
