"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Bell, Calendar, CheckCircle2, Clock, ArrowRight, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { INote, INoteCustomerRef } from "@/types/Note";

export function UpcomingNotes() {
  const [notes, setNotes] = useState<INote[]>([]);
  const [meta, setMeta] = useState({ overdueCount: 0, todayCount: 0, totalPending: 0 });
  const [loading, setLoading] = useState(true);

  const fetchUpcoming = async () => {
    try {
      const res = await fetch("/api/notes/upcoming", { cache: "no-store" });
      const data = await res.json();
      if (data.success) {
        setNotes(data.data || []);
        if (data.meta) setMeta(data.meta);
      }
    } catch (error) {
      console.error("Yaklaşan notlar yüklenemedi:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUpcoming();
  }, []);

  const handleComplete = async (id: string) => {
    try {
      const res = await fetch(`/api/notes/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ durum: "tamamlandi" }),
      });
      if (res.ok) {
        toast.success("Not tamamlandı olarak işaretlendi");
        setNotes((prev) => prev.filter((n) => n._id !== id));
        setMeta((prev) => ({ ...prev, totalPending: Math.max(0, prev.totalPending - 1) }));
      }
    } catch {
      toast.error("İşlem sırasında hata oluştu");
    }
  };

  const handleSnoozeOneHour = async (id: string) => {
    try {
      const nextDate = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const res = await fetch(`/api/notes/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hatirlatma_tarihi: nextDate }),
      });
      if (res.ok) {
        toast.success("Hatırlatma 1 saat ertelendi");
        fetchUpcoming();
      }
    } catch {
      toast.error("Erteleme sırasında hata oluştu");
    }
  };

  const getPersonName = (note: INote) => {
    if (note.musteri_id && typeof note.musteri_id === "object") {
      const c = note.musteri_id as INoteCustomerRef;
      return `${c.ad} ${c.soyad}`;
    }
    return note.kisi_adi || null;
  };

  if (loading) {
    return (
      <Card className="h-full">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bell className="h-5 w-5" />
            Notlar & Hatırlatmalar
          </CardTitle>
          <CardDescription>Yükleniyor...</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card className={`h-full ${meta.overdueCount > 0 ? "border-l-4 border-l-amber-500" : ""}`}>
      <CardHeader className="flex flex-row items-start justify-between space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2">
            {meta.overdueCount > 0 ? (
              <AlertTriangle className="h-5 w-5 text-amber-600" />
            ) : (
              <Bell className="h-5 w-5 text-blue-600" />
            )}
            Notlar & Hatırlatmalar
          </CardTitle>
          <CardDescription className="mt-1">
            {meta.overdueCount > 0
              ? `${meta.overdueCount} gecikmiş, toplam ${meta.totalPending} bekleyen not`
              : meta.totalPending > 0
                ? `Toplam ${meta.totalPending} bekleyen not bulunuyor`
                : "Yaklaşan hatırlatma bulunmuyor."}
          </CardDescription>
        </div>
        <Button asChild size="sm" variant="outline">
          <Link href="/notlar" className="flex items-center gap-1">
            Tümünü Gör
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </Button>
      </CardHeader>
      <CardContent>
        {notes.length === 0 ? (
          <div className="text-sm text-muted-foreground py-4 text-center">
            Planlanmış aktif hatırlatma yok.{" "}
            <Link href="/notlar" className="text-blue-600 hover:underline font-medium">
              Yeni not ekle
            </Link>
          </div>
        ) : (
          <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
            {notes.map((note) => {
              const isOverdue =
                note.hatirlatma_tarihi && new Date(note.hatirlatma_tarihi) < new Date();
              const person = getPersonName(note);

              return (
                <div
                  key={note._id}
                  className={`flex items-center justify-between gap-2 p-2.5 border rounded-lg transition-colors ${
                    isOverdue
                      ? "bg-amber-50/70 border-amber-200 hover:bg-amber-50"
                      : "bg-muted/30 hover:bg-muted/60"
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="font-medium text-sm flex items-center gap-2 flex-wrap">
                      <span className="truncate">{note.baslik}</span>
                      {note.kaynak === "telegram" && (
                        <Badge variant="secondary" className="text-[10px] px-1.5 h-5">
                          Telegram
                        </Badge>
                      )}
                      {isOverdue && (
                        <Badge variant="destructive" className="text-[10px] px-1.5 h-5">
                          Gecikti
                        </Badge>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground flex items-center gap-3 flex-wrap">
                      {note.hatirlatma_tarihi && (
                        <span className="flex items-center gap-1">
                          <Calendar className="h-3 w-3" />
                          {new Date(note.hatirlatma_tarihi).toLocaleString("tr-TR", {
                            day: "2-digit",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      )}
                      {person && <span className="truncate">👤 {person}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      size="icon"
                      variant="ghost"
                      title="1 saat ertele"
                      className="h-8 w-8 text-muted-foreground hover:text-amber-600"
                      onClick={() => handleSnoozeOneHour(note._id)}
                    >
                      <Clock className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      title="Tamamlandı olarak işaretle"
                      className="h-8 w-8 text-muted-foreground hover:text-green-600"
                      onClick={() => handleComplete(note._id)}
                    >
                      <CheckCircle2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
