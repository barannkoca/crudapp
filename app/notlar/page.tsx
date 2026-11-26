"use client";

import { useEffect, useState } from "react";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CustomerSelect } from "@/components/CustomerSelect";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import {
  Calendar,
  Check,
  Clock,
  Pencil,
  Plus,
  Search,
  Send,
  StickyNote,
  Trash2,
  User,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { INote, INoteCustomerRef, NotePriority } from "@/types/Note";
import { ICustomer } from "@/types/Customer";

type FilterTab = "bekliyor" | "geciken" | "tamamlandi" | "tumu";

function formatReminderLabel(isoString: string): string {
  const d = new Date(isoString);
  const now = new Date();
  const isSameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();

  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const isTomorrow =
    d.getFullYear() === tomorrow.getFullYear() &&
    d.getMonth() === tomorrow.getMonth() &&
    d.getDate() === tomorrow.getDate();

  const time = d.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });

  if (isSameDay) return `Bugün, ${time}`;
  if (isTomorrow) return `Yarın, ${time}`;

  return d.toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "short",
    ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  }) + `, ${time}`;
}

export default function NotlarPage() {
  const [notes, setNotes] = useState<INote[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<FilterTab>("bekliyor");
  const [searchTerm, setSearchTerm] = useState("");

  // Modal state (Yeni Not / Düzenle)
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [baslik, setBaslik] = useState("");
  const [icerik, setIcerik] = useState("");
  const [kisiAdi, setKisiAdi] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<ICustomer | undefined>(undefined);
  const [hatirlatmaTarihi, setHatirlatmaTarihi] = useState("");
  const [oncelik, setOncelik] = useState<NotePriority>("normal");
  const [submitting, setSubmitting] = useState(false);

  const fetchNotes = async (tab: FilterTab = activeTab, search: string = searchTerm) => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (tab !== "tumu") params.set("durum", tab);
      if (search.trim()) params.set("search", search.trim());

      const res = await fetch(`/api/notes?${params.toString()}`, { cache: "no-store" });
      const data = await res.json();
      if (data.success) {
        setNotes(data.data || []);
      } else {
        toast.error(data.error || "Notlar yüklenemedi");
      }
    } catch {
      toast.error("Notlar yüklenirken bağlantı hatası oluştu");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchNotes(activeTab, searchTerm);
    }, 180);
    return () => clearTimeout(timer);
  }, [activeTab, searchTerm]);

  const resetForm = () => {
    setEditingNoteId(null);
    setBaslik("");
    setIcerik("");
    setKisiAdi("");
    setSelectedCustomer(undefined);
    setHatirlatmaTarihi("");
    setOncelik("normal");
  };

  const openCreateDialog = () => {
    resetForm();
    setDialogOpen(true);
  };

  const openEditDialog = (note: INote) => {
    setEditingNoteId(note._id);
    setBaslik(note.baslik);
    setIcerik(note.icerik);
    setKisiAdi(note.kisi_adi || "");
    if (note.musteri_id && typeof note.musteri_id === "object") {
      const c = note.musteri_id as INoteCustomerRef;
      setSelectedCustomer({
        _id: c._id,
        ad: c.ad,
        soyad: c.soyad,
        telefon_no: c.telefon_no,
      } as ICustomer);
    } else {
      setSelectedCustomer(undefined);
    }
    setHatirlatmaTarihi(note.hatirlatma_tarihi || "");
    setOncelik(note.oncelik || "normal");
    setDialogOpen(true);
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!baslik.trim() || !icerik.trim()) {
      toast.error("Başlık ve not içeriği zorunludur");
      return;
    }

    try {
      setSubmitting(true);
      const payload = {
        baslik: baslik.trim(),
        icerik: icerik.trim(),
        musteri_id: selectedCustomer?._id || null,
        kisi_adi: kisiAdi.trim() || null,
        hatirlatma_tarihi: hatirlatmaTarihi ? new Date(hatirlatmaTarihi).toISOString() : null,
        oncelik,
      };

      const url = editingNoteId ? `/api/notes/${editingNoteId}` : "/api/notes";
      const method = editingNoteId ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (res.ok && data.success) {
        toast.success(editingNoteId ? "Not güncellendi" : "Not kaydedildi");
        setDialogOpen(false);
        resetForm();
        fetchNotes(activeTab, searchTerm);
      } else {
        toast.error(data.error || "İşlem başarısız");
      }
    } catch {
      toast.error("Kaydetme sırasında hata oluştu");
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (note: INote) => {
    const nextStatus = note.durum === "tamamlandi" ? "bekliyor" : "tamamlandi";
    try {
      const res = await fetch(`/api/notes/${note._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ durum: nextStatus }),
      });
      if (res.ok) {
        toast.success(nextStatus === "tamamlandi" ? "Tamamlandı" : "Tekrar bekleyene alındı");
        fetchNotes(activeTab, searchTerm);
      }
    } catch {
      toast.error("Durum güncellenemedi");
    }
  };

  const handleSnooze = async (noteId: string, mode: "1h" | "tomorrow" | "week") => {
    const nextDate = new Date();
    if (mode === "1h") {
      nextDate.setTime(Date.now() + 60 * 60 * 1000);
    } else if (mode === "tomorrow") {
      nextDate.setDate(nextDate.getDate() + 1);
      nextDate.setHours(9, 0, 0, 0);
    } else {
      nextDate.setDate(nextDate.getDate() + 7);
      nextDate.setHours(9, 0, 0, 0);
    }

    try {
      const res = await fetch(`/api/notes/${noteId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          durum: "bekliyor",
          hatirlatma_tarihi: nextDate.toISOString(),
        }),
      });
      if (res.ok) {
        toast.success(
          mode === "1h"
            ? "1 saat ertelendi"
            : mode === "tomorrow"
              ? "Yarın 09:00'a ertelendi"
              : "1 hafta ertelendi"
        );
        fetchNotes(activeTab, searchTerm);
      }
    } catch {
      toast.error("Erteleme başarısız");
    }
  };

  const handleDelete = async (noteId: string) => {
    if (!confirm("Bu notu silmek istediğinize emin misiniz?")) return;
    try {
      const res = await fetch(`/api/notes/${noteId}`, { method: "DELETE" });
      if (res.ok) {
        toast.success("Not silindi");
        setNotes((prev) => prev.filter((n) => n._id !== noteId));
      }
    } catch {
      toast.error("Not silinemedi");
    }
  };

  const getCustomerDisplay = (note: INote) => {
    if (note.musteri_id && typeof note.musteri_id === "object") {
      const c = note.musteri_id as INoteCustomerRef;
      return `${c.ad} ${c.soyad}`;
    }
    return note.kisi_adi || null;
  };

  const tabs: Array<{ key: FilterTab; label: string }> = [
    { key: "bekliyor", label: "Bekleyenler" },
    { key: "geciken", label: "Gecikenler" },
    { key: "tamamlandi", label: "Tamamlananlar" },
    { key: "tumu", label: "Tümü" },
  ];

  return (
    <div className="flex flex-col w-full min-h-screen bg-muted/20">
      {/* Üst Header */}
      <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-background px-6 w-full">
        <div className="flex items-center gap-2">
          <SidebarTrigger />
          <Separator orientation="vertical" className="mr-2 h-4" />
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink href="/dashboard">Dashboard</BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>Notlar</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        </div>
      </header>

      {/* Ana İçerik */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-6 py-8 space-y-6">
        {/* Başlık ve Yeni Not Butonu */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              Notlar & Hatırlatmalar
            </h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Görüşme notlarınızı ve yaklaşan hatırlatmalarınızı tek yerden yönetin.
            </p>
          </div>
          <Button onClick={openCreateDialog} className="shrink-0 gap-1.5">
            <Plus className="h-4 w-4" />
            Yeni Not
          </Button>
        </div>

        {/* Filtre Çubuğu */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center rounded-lg bg-muted p-1 w-fit">
            {tabs.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`px-3 py-1.5 text-sm font-medium rounded-md transition-all ${
                    active
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Ara..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-9 bg-background h-9"
            />
          </div>
        </div>

        {/* Not Listesi */}
        <div className="rounded-xl border bg-background shadow-xs overflow-hidden">
          {loading ? (
            <div className="py-16 text-center text-sm text-muted-foreground">
              Yükleniyor...
            </div>
          ) : notes.length === 0 ? (
            <div className="py-16 px-6 text-center space-y-3">
              <div className="mx-auto w-10 h-10 rounded-full bg-muted flex items-center justify-center">
                <StickyNote className="h-5 w-5 text-muted-foreground" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">Not bulunamadı</p>
                <p className="text-xs text-muted-foreground">
                  {searchTerm
                    ? "Arama kriterinize uygun not yok."
                    : "Yeni bir görüşme notu veya hatırlatma ekleyerek başlayabilirsiniz."}
                </p>
              </div>
              {!searchTerm && (
                <Button size="sm" variant="outline" onClick={openCreateDialog} className="mt-2">
                  <Plus className="h-3.5 w-3.5 mr-1" />
                  İlk Notu Ekle
                </Button>
              )}
            </div>
          ) : (
            <div className="divide-y">
              {notes.map((note) => {
                const isDone = note.durum === "tamamlandi";
                const isOverdue =
                  !isDone &&
                  Boolean(note.hatirlatma_tarihi) &&
                  new Date(note.hatirlatma_tarihi!) < new Date();
                const person = getCustomerDisplay(note);

                return (
                  <div
                    key={note._id}
                    className={`group flex items-start gap-3.5 px-5 py-4 transition-colors hover:bg-muted/30 ${
                      isDone ? "opacity-60" : ""
                    }`}
                  >
                    {/* Tamamlama Checkbox */}
                    <button
                      type="button"
                      onClick={() => handleToggleStatus(note)}
                      title={isDone ? "Tekrar bekleyene al" : "Tamamlandı olarak işaretle"}
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                        isDone
                          ? "border-emerald-600 bg-emerald-600 text-white"
                          : "border-muted-foreground/40 hover:border-emerald-600 hover:bg-emerald-50"
                      }`}
                    >
                      {isDone && <Check className="h-3 w-3 stroke-[3]" />}
                    </button>

                    {/* İçerik */}
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        {note.oncelik === "yuksek" && !isDone && (
                          <span
                            className="h-2 w-2 rounded-full bg-red-500 shrink-0"
                            title="Yüksek öncelik"
                          />
                        )}
                        <h3
                          className={`text-sm font-medium text-foreground leading-snug ${
                            isDone ? "line-through text-muted-foreground" : ""
                          }`}
                        >
                          {note.baslik}
                        </h3>
                      </div>

                      {note.icerik && note.icerik !== note.baslik && (
                        <p className="text-sm text-muted-foreground whitespace-pre-wrap leading-relaxed line-clamp-3">
                          {note.icerik}
                        </p>
                      )}

                      {/* Meta Satırı */}
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-xs text-muted-foreground">
                        {note.hatirlatma_tarihi && (
                          <span
                            className={`inline-flex items-center gap-1 ${
                              isOverdue
                                ? "text-red-600 font-medium"
                                : "text-muted-foreground"
                            }`}
                          >
                            <Calendar className="h-3.5 w-3.5" />
                            {formatReminderLabel(note.hatirlatma_tarihi)}
                            {isOverdue && " · Gecikti"}
                          </span>
                        )}

                        {person && (
                          <span className="inline-flex items-center gap-1">
                            <User className="h-3.5 w-3.5" />
                            {person}
                          </span>
                        )}

                        {note.kaynak === "telegram" && (
                          <span className="inline-flex items-center gap-1 text-sky-600">
                            <Send className="h-3 w-3" />
                            Telegram
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Sağ Aksiyonlar */}
                    <div className="flex items-center gap-1 shrink-0 opacity-80 group-hover:opacity-100 transition-opacity">
                      {!isDone && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8 text-muted-foreground hover:text-foreground"
                              title="Ertele"
                            >
                              <Clock className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => handleSnooze(note._id, "1h")}>
                              +1 Saat Ertele
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleSnooze(note._id, "tomorrow")}>
                              Yarın 09:00
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleSnooze(note._id, "week")}>
                              1 Hafta Sonra
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}

                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-muted-foreground hover:text-foreground"
                        title="Düzenle"
                        onClick={() => openEditDialog(note)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>

                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-muted-foreground hover:text-destructive"
                        title="Sil"
                        onClick={() => handleDelete(note._id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>

      {/* Yeni Not / Düzenle Modal */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) resetForm();
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingNoteId ? "Notu Düzenle" : "Yeni Not"}</DialogTitle>
            <DialogDescription>
              Not detaylarını ve isterseniz hatırlatma zamanını belirleyin.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveNote} className="space-y-4 pt-1">
            <div className="space-y-1.5">
              <Label htmlFor="modal-baslik">Başlık *</Label>
              <Input
                id="modal-baslik"
                placeholder="Örn: Ahmet Bey'i geri ara"
                value={baslik}
                onChange={(e) => setBaslik(e.target.value)}
                required
                autoFocus
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="modal-icerik">Not *</Label>
              <Textarea
                id="modal-icerik"
                rows={4}
                placeholder="Görüşme detayları, istenecek belgeler..."
                value={icerik}
                onChange={(e) => setIcerik(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label>Hatırlatma Tarihi ve Saati</Label>
              <DateTimePicker
                value={hatirlatmaTarihi}
                onChange={setHatirlatmaTarihi}
                placeholder="Takvimden tarih ve saat seçin..."
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Öncelik</Label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(["dusuk", "normal", "yuksek"] as NotePriority[]).map((p) => (
                    <Button
                      key={p}
                      type="button"
                      size="sm"
                      variant={oncelik === p ? "default" : "outline"}
                      className="h-9 text-xs"
                      onClick={() => setOncelik(p)}
                    >
                      {p === "dusuk" ? "Düşük" : p === "normal" ? "Normal" : "Yüksek"}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="modal-kisi">Kişi Adı</Label>
                <Input
                  id="modal-kisi"
                  placeholder="Örn: Mehmet Yılmaz"
                  value={kisiAdi}
                  onChange={(e) => setKisiAdi(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label>Kayıtlı Müşteri Bağla (Opsiyonel)</Label>
                {selectedCustomer && (
                  <button
                    type="button"
                    onClick={() => setSelectedCustomer(undefined)}
                    className="text-xs text-muted-foreground hover:text-destructive inline-flex items-center gap-0.5"
                  >
                    <X className="h-3 w-3" /> Temizle
                  </button>
                )}
              </div>
              <CustomerSelect
                selectedCustomer={selectedCustomer}
                onCustomerSelect={(c) => {
                  setSelectedCustomer(c);
                  if (!kisiAdi) setKisiAdi(`${c.ad} ${c.soyad}`);
                }}
                placeholder="Müşteri seçin..."
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={submitting}
              >
                İptal
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting
                  ? "Kaydediliyor..."
                  : editingNoteId
                    ? "Değişiklikleri Kaydet"
                    : "Notu Kaydet"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
