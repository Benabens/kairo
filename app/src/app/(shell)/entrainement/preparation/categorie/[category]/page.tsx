import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CategoryPage } from "@/components/prep/category-page";
import { categoryByKey } from "@/lib/prep/catalog";

export async function generateMetadata({ params }: { params: Promise<{ category: string }> }): Promise<Metadata> {
  const category = categoryByKey((await params).category);
  return { title: category ? `Préparation · ${category.name}` : "Préparation" };
}

export default async function CategoryPreparationPage({ params }: { params: Promise<{ category: string }> }) {
  const category = categoryByKey((await params).category);
  if (!category) notFound();
  return <CategoryPage category={category} />;
}
