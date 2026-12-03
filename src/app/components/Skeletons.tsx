"use client";
import React from "react";

// Shimmering placeholder blocks shown while data loads (instead of a full-screen spinner).
const Bone = ({ className = "" }: { className?: string }) => (
  <div className={`bg-slate-200/80 animate-pulse rounded-full ${className}`} />
);

/** Grid of prompt-card placeholders (Manage Prompts / Prompts Repository). */
export const CardGridSkeleton = ({ count = 10 }: { count?: number }) => (
  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3" aria-busy="true" aria-label="Loading">
    {Array.from({ length: count }, (_, i) => (
      <div key={i} className="bg-white border border-gray-100 rounded-2xl p-4 flex flex-col">
        <div className="flex items-center justify-between gap-3">
          <Bone className="w-8 h-8" />
          <Bone className="h-6 w-2/5" />
        </div>
        <Bone className="h-3.5 w-full mt-5" />
        <Bone className="h-3.5 w-4/5 mt-2.5" />
        <Bone className="h-3.5 w-3/5 mt-2.5" />
        <div className="flex gap-2 mt-5">
          <Bone className="h-6 w-1/3" />
          <Bone className="h-6 w-1/3" />
        </div>
        <div className="flex items-center justify-between mt-5">
          <Bone className="h-9 w-1/3 rounded-lg" />
          <div className="flex gap-2">
            <Bone className="w-5 h-5 rounded-md" />
            <Bone className="w-5 h-5 rounded-md" />
            <Bone className="w-5 h-5 rounded-md" />
          </div>
        </div>
      </div>
    ))}
  </div>
);

/** Table rows placeholder — drop inside an existing table card. */
export const RowsSkeleton = ({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) => (
  <div className="divide-y divide-gray-100" aria-busy="true" aria-label="Loading">
    {Array.from({ length: rows }, (_, r) => (
      <div key={r} className="flex items-center gap-6 px-5 py-4">
        {Array.from({ length: cols }, (_, c) => (
          <Bone key={c} className={`h-3.5 ${c === 0 ? "w-1/5" : c === cols - 1 ? "w-16 ml-auto" : "flex-1"}`} />
        ))}
      </div>
    ))}
  </div>
);

/** Full table card placeholder: blue header bar + rows. */
export const TableSkeleton = ({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) => (
  <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
    <div className="h-12 bg-blue-500/80 animate-pulse" />
    <RowsSkeleton rows={rows} cols={cols} />
  </div>
);

/** Chip placeholders (e.g. column list). */
export const ChipsSkeleton = ({ count = 8 }: { count?: number }) => (
  <div className="flex flex-wrap gap-2" aria-busy="true" aria-label="Loading">
    {Array.from({ length: count }, (_, i) => (
      <Bone key={i} className={`h-8 ${["w-20", "w-28", "w-24", "w-32"][i % 4]}`} />
    ))}
  </div>
);

/** Prompt result placeholder: tab pills + three chart cards. */
export const ResultSkeleton = () => (
  <div className="mt-4" aria-busy="true" aria-label="Loading result">
    <div className="flex items-center justify-between">
      <div className="flex gap-2 p-1 bg-gray-100 rounded-full">
        <Bone className="h-9 w-24" />
        <Bone className="h-9 w-20" />
        <Bone className="h-9 w-24" />
      </div>
      <Bone className="h-10 w-40 rounded-lg" />
    </div>
    <div className="mt-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="bg-white border border-gray-100 rounded-2xl p-4">
          <Bone className="h-4 w-1/3 mx-auto" />
          <div className="mt-4 h-[220px] bg-slate-100 animate-pulse rounded-xl" />
          <Bone className="h-3 w-4/5 mt-4" />
          <Bone className="h-3 w-3/5 mt-2" />
        </div>
      ))}
    </div>
  </div>
);
