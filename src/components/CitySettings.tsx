import {emitAppEvent, onAppEvent } from "../events";
import { useState, useEffect } from "react";
import { TURKEY_CITIES, type PrayerTimesConfig } from "../../shared/prayerTimes";
import { loadPrayerConfig, savePrayerConfig } from "../prayerStore";
import { loadWeatherCity, saveWeatherCity } from "../footerInfo";

export function CitySettings() {
  const [prayerConfig, setPrayerConfig] = useState<PrayerTimesConfig>(() => {
    const prayer = loadPrayerConfig();
    return {
      ...prayer,
      city: prayer.city || loadWeatherCity() || "Ankara",
    };
  });
  const currentCity = prayerConfig.city;

  const cities = Object.values(TURKEY_CITIES)
    .filter((v, i, a) => a.findIndex((t) => t.city === v.city) === i)
    .sort((a, b) => a.city.localeCompare(b.city, "tr"));

  useEffect(() => {
    const handlePrayerChange = () => {
      const cfg = loadPrayerConfig();
      setPrayerConfig(cfg);
    };
    return onAppEvent("ack-prayer-config-changed", () => handlePrayerChange());
  }, []);

  function updatePrayerSettings(nextPrayer: PrayerTimesConfig, toastText: string) {
    setPrayerConfig(nextPrayer);
    savePrayerConfig(nextPrayer);
    emitAppEvent("ack-settings-toast", toastText,);
  }

  function handleCityChange(selectedCityName: string) {
    const found = (Object.values(TURKEY_CITIES) as { city: string; lat: number; lng: number }[]).find(
      (c) => c.city === selectedCityName
    );
    if (!found) return;

    // 1. Hava durumu şehrini güncelle
    saveWeatherCity(found.city);

    // 2. Namaz vakitleri konfigürasyonunu yeni koordinatlarla güncelle
    const currentPrayer = loadPrayerConfig();
    const nextPrayer: PrayerTimesConfig = {
      ...currentPrayer,
      city: found.city,
      latitude: found.lat,
      longitude: found.lng,
    };
    updatePrayerSettings(nextPrayer, `Konum ${found.city} olarak güncellendi.`);
  }

  function handleNotifyAtTimeChange(enabled: boolean) {
    const nextPrayer: PrayerTimesConfig = { ...prayerConfig, notifyAtTime: enabled };
    updatePrayerSettings(
      nextPrayer,
      enabled ? "Vakit girdiğinde bildirim gönderilecek." : "Vakit giriş bildirimleri kapatıldı."
    );
  }

  function handleBeforeMinutesChange(minutes: number) {
    const nextPrayer: PrayerTimesConfig = { ...prayerConfig, notifyBeforeMinutes: minutes };
    updatePrayerSettings(
      nextPrayer,
      minutes > 0 ? `Vaktin ${minutes} dakika öncesinde hatırlatılacak.` : "Vakit öncesi hatırlatma kapatıldı."
    );
  }

  return (
    <section className="settings-card surface local-settings" aria-labelledby="city-settings-title">
      <div className="settings-card-heading">
        <div>
          <h2 id="city-settings-title">Şehir, Konum ve Namaz Vakti Hatırlatmaları</h2>
          <p className="task-hint">
            Hava durumu ve namaz vakitleri için geçerli şehir ile vakit bildirim zamanlaması.
          </p>
        </div>
      </div>
      <div className="city-settings-grid">
        <label className="archive-field">
          Bulunduğun İl
          <select
            className="city-settings-select"
            value={currentCity}
            onChange={(e) => handleCityChange(e.target.value)}
          >
            {cities.map((c) => (
              <option key={c.city} value={c.city}>
                {c.city}
              </option>
            ))}
          </select>
        </label>

        <label className="archive-field">
          Vakit Öncesi Hatırlatma
          <select
            className="city-settings-select"
            value={prayerConfig.notifyBeforeMinutes}
            onChange={(e) => handleBeforeMinutesChange(Number(e.target.value))}
          >
            <option value={0}>Kapalı</option>
            <option value={5}>5 dakika önce</option>
            <option value={10}>10 dakika önce</option>
            <option value={15}>15 dakika önce</option>
            <option value={20}>20 dakika önce</option>
            <option value={30}>30 dakika önce</option>
            <option value={45}>45 dakika önce</option>
          </select>
        </label>

        <label className="archive-field">
          Vaktinde Bildirim
          <span className="city-switch-box">
            <span>Ezan vakti girdiğinde</span>
            <input
              type="checkbox"
              role="switch"
              className="ack-switch is-compact"
              checked={prayerConfig.notifyAtTime}
              onChange={(e) => handleNotifyAtTimeChange(e.target.checked)}
            />
          </span>
        </label>
      </div>
    </section>
  );
}
