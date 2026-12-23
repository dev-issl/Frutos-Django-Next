"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import Container from "@/app/dashboard/_components/Container";
import StockReportPanel from "@/app/dashboard/_components/StockReportPanel";

export default function ProductStockReportPage() {
  return (
    <Container
      title="Stock Management"
      description="Monitor inventory levels, product demand, category trends, and export reports."
      actions={
        <Link
          href="/dashboard/products"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors no-underline"
        >
          <ArrowLeft size={13} /> Products
        </Link>
      }
    >
      <StockReportPanel showHeader={false} />
    </Container>
  );
}
