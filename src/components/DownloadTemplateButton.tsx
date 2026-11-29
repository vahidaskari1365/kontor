"use client";

import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { downloadTemplate } from "@/lib/excel";

export function DownloadTemplateButton() {
  const [loading, setLoading] = useState(false);

  return (
    <button
      type="button"
      className="btn btn-dark"
      disabled={loading}
      onClick={async () => {
        setLoading(true);
        try {
          await downloadTemplate();
        } finally {
          setLoading(false);
        }
      }}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
      دانلود قالب اکسل
    </button>
  );
}
