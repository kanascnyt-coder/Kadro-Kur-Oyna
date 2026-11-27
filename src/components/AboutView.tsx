export function AboutView() {
  return (
    <section className="max-w-[1100px] mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="glass-panel rounded-3xl overflow-hidden">
        <div className="h-48 sm:h-64 relative overflow-hidden">
          <img
            src="/src/assets/images/stadium_turf_aerial_1795774549475.jpg"
            alt="Halı saha yukarıdan görünüm"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#101827] via-[#101827]/45 to-transparent" />
          <div className="absolute bottom-5 left-6 right-6">
            <p className="text-xs font-bold text-emerald-400">Platform Vizyonu</p>
            <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-white">
              KadroKur Hakkında
            </h2>
          </div>
        </div>

        <div className="p-6 sm:p-8 space-y-6">
          <p className="text-sm text-slate-300 leading-relaxed max-w-3xl">
            KadroKur&apos;un amacı, halı saha oyuncularının ve organizatörlerin kolayca maç
            organize etmesini, kadro kurmasını, 3D taktik tahtasında diziliş belirlemesini ve
            şeffaf puan tablolu turnuvalar düzenlemesini sağlamaktır.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-white/10 bg-[#090D16]/75 p-5 space-y-1.5">
              <h3 className="text-sm font-extrabold text-white">Anlık Maç Odaları</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Davet bağlantısı, şifre koruması ve transaction tabanlı kadro senkronizasyonuyla
                çakışmasız maç organizasyonu.
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-[#090D16]/75 p-5 space-y-1.5">
              <h3 className="text-sm font-extrabold text-white">FC 27 Oyuncu Kartları</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Her oyuncu kendi yetenek puanlarını ve kart temasını oluşturup PNG olarak
                indirebilir ve maç odalarında kullanabilir.
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-[#090D16]/75 p-5 space-y-1.5">
              <h3 className="text-sm font-extrabold text-white">Akıllı Turnuva Merkezi</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Otomatik fikstür, 3/1/0 puan hesaplama, averaj sıralaması ve şampiyonluk görünümü.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
