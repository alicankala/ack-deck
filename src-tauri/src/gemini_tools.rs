use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
#[derive(Deserialize, Serialize)]
pub struct PreparedCall {
    pub name: String,
    pub args: Value,
}
fn fields(name: &str) -> Option<(&'static [&'static str], &'static [&'static str])> {
    Some(match name {
        "plan_actions" => (&["actions"], &["actions"]),
        "create_tasks" => (&["texts", "projectId"], &["texts"]),
        "update_project" => (&["projectId", "nextStep", "workspaceId"], &["projectId"]),
        "create_task" => (
            &[
                "text",
                "dueDate",
                "dueTime",
                "priority",
                "reminder",
                "projectId",
                "workspaceId",
                "checklist",
                "reminderLeadMinutes",
            ],
            &["text"],
        ),
        "update_task" => (
            &[
                "taskId",
                "text",
                "dueDate",
                "dueTime",
                "priority",
                "reminder",
                "projectId",
                "workspaceId",
                "checklist",
                "reminderLeadMinutes",
            ],
            &["taskId"],
        ),
        "complete_task" | "delete_task" => (&["taskId"], &["taskId"]),
        "create_note" => (
            &["title", "content", "projectId", "workspaceId"],
            &["title", "content"],
        ),
        "update_note" => (
            &["noteId", "title", "content", "projectId", "workspaceId"],
            &["noteId"],
        ),
        "delete_note" => (&["noteId"], &["noteId"]),
        "create_archive" => (
            &["title", "category", "description", "date", "tags"],
            &["title", "category", "description"],
        ),
        "update_archive" => (
            &[
                "archiveId",
                "title",
                "category",
                "description",
                "date",
                "tags",
            ],
            &["archiveId"],
        ),
        "delete_archive" => (&["archiveId"], &["archiveId"]),
        "create_study_program" => (
            &["name", "startDate", "endDate", "sessions"],
            &["name", "sessions"],
        ),
        "update_study_program" => (
            &["programId", "name", "startDate", "endDate", "active", "sessions"],
            &["programId"],
        ),
        "delete_study_program" => (&["programId"], &["programId"]),
        "create_media_item" => (
            &[
                "mediaType",
                "title",
                "mediaStatus",
                "rating",
                "progress",
                "review",
                "year",
                "creator",
            ],
            &["mediaType", "title"],
        ),
        "update_media_item" => (
            &[
                "mediaId",
                "title",
                "mediaStatus",
                "rating",
                "progress",
                "review",
                "year",
                "creator",
            ],
            &["mediaId"],
        ),
        "delete_media_item" => (&["mediaId"], &["mediaId"]),
        "create_subscription" => (
            &[
                "name",
                "amount",
                "currency",
                "cycle",
                "periodDays",
                "nextPayment",
                "subCategory",
                "autoRenew",
                "reminderDays",
                "note",
            ],
            &["name", "amount", "nextPayment"],
        ),
        "update_subscription" => (
            &[
                "subscriptionId",
                "name",
                "amount",
                "currency",
                "cycle",
                "periodDays",
                "nextPayment",
                "subCategory",
                "subStatus",
                "autoRenew",
                "reminderDays",
                "note",
            ],
            &["subscriptionId"],
        ),
        "delete_subscription" => (&["subscriptionId"], &["subscriptionId"]),
        "mark_prayer" => (&["prayerName", "prayerStatus", "date"], &["prayerName", "prayerStatus"]),
        "mark_study_attendance" => (&["blockId", "attendanceStatus"], &["blockId", "attendanceStatus"]),
        "control_pomodoro" => (&["pomodoroAction", "minutes", "pomodoroMode"], &["pomodoroAction"]),
        "open_project" => (&["projectId", "mode"], &["projectId", "mode"]),
        "open_workspace" => (&["workspaceId"], &["workspaceId"]),
        "open_shortcut" => (&["shortcutId"], &["shortcutId"]),
        "navigate" => (&["page"], &["page"]),
        "start_speed_test" => (&[], &[]),
        _ => return None,
    })
}
fn valid_sessions(value: &Value) -> bool {
    value.as_array().is_some_and(|items| {
        !items.is_empty()
            && items.len() <= 60
            && items.iter().all(|item| {
                item.as_object().is_some_and(|o| {
                    o.keys().all(|k| {
                        ["id", "subject", "topic", "weekdays", "time", "minutes"]
                            .contains(&k.as_str())
                    }) && o
                        .get("subject")
                        .and_then(Value::as_str)
                        .is_some_and(|s| !s.trim().is_empty() && s.chars().count() <= 160)
                        && o.get("topic")
                            .map_or(true, |v| v.is_null() || v.as_str().is_some_and(|s| s.chars().count() <= 500))
                        && o.get("time")
                            .and_then(Value::as_str)
                            .is_some_and(|s| s.len() <= 5 && !s.trim().is_empty())
                        && o.get("minutes")
                            .and_then(Value::as_u64)
                            .is_some_and(|m| (10..=240).contains(&m))
                        && o.get("weekdays").and_then(Value::as_array).is_some_and(|days| {
                            !days.is_empty()
                                && days.len() <= 7
                                && days
                                    .iter()
                                    .all(|d| d.as_u64().is_some_and(|n| (1..=7).contains(&n)))
                        })
                })
            })
    })
}
pub fn valid_call(call: &PreparedCall) -> bool {
    let Some((allowed, required)) = fields(&call.name) else {
        return false;
    };
    let Some(args) = call.args.as_object() else {
        return false;
    };
    if call.args.to_string().len() > 100000
        || args.keys().any(|key| !allowed.contains(&key.as_str()))
        || required.iter().any(|key| !args.contains_key(*key))
    {
        return false;
    }
    args.iter().all(|(key, value)| match key.as_str() {
        "actions" => value.as_array().is_some_and(|items| {
            !items.is_empty()
                && items.len() <= 8
                && items.iter().all(|item| {
                    let Some(object) = item.as_object() else {
                        return false;
                    };
                    let Some(name) = object.get("name").and_then(Value::as_str) else {
                        return false;
                    };
                    if ![
                        "create_task",
                        "update_task",
                        "complete_task",
                        "create_note",
                        "update_note",
                        "update_project",
                        "create_archive",
                        "create_study_program",
                        "update_study_program",
                        "create_media_item",
                        "update_media_item",
                        "create_subscription",
                        "update_subscription",
                        "mark_prayer",
                        "mark_study_attendance",
                    ]
                    .contains(&name)
                    {
                        return false;
                    }
                    let mut args = object.clone();
                    args.remove("name");
                    valid_call(&PreparedCall {
                        name: name.into(),
                        args: Value::Object(args),
                    })
                })
        }),
        "sessions" => valid_sessions(value),
        "active" => value.is_boolean(),
        "texts" => value.as_array().is_some_and(|items| {
            !items.is_empty()
                && items.len() <= 8
                && items.iter().all(|v| {
                    v.as_str()
                        .is_some_and(|s| !s.trim().is_empty() && s.chars().count() <= 160)
                })
        }),
        "checklist" => value.as_array().is_some_and(|items| {
            items.len() <= 100
                && items.iter().all(|v| {
                    v.as_object().is_some_and(|o| {
                        o.len() == 3
                            && o.get("id").and_then(Value::as_str).is_some_and(|s| {
                                !s.is_empty()
                                    && s.len() <= 128
                                    && s.bytes()
                                        .all(|b| b.is_ascii_alphanumeric() || b"_.-".contains(&b))
                            })
                            && o.get("text")
                                .and_then(Value::as_str)
                                .is_some_and(|s| !s.trim().is_empty() && s.chars().count() <= 200)
                            && o.get("completed").is_some_and(Value::is_boolean)
                    })
                })
        }),
        "reminderLeadMinutes" => value.as_u64().is_some_and(|v| v <= 10080),
        "projectId" | "workspaceId" | "programId" | "mediaId" | "subscriptionId" => {
            value.is_null()
                || value.as_str().is_some_and(|s| {
                    !s.is_empty()
                        && s.len() <= 128
                        && s.bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b"_.-".contains(&b))
                })
        }
        "blockId" => value.as_str().is_some_and(|s| {
            !s.is_empty()
                && s.len() <= 200
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_.:-".contains(&b))
        }),
        "amount" => value.as_f64().is_some_and(|v| v.is_finite() && (0.0..=1_000_000_000.0).contains(&v)),
        "currency" => matches!(value.as_str(), Some("TRY" | "USD" | "EUR" | "GBP")),
        "cycle" => matches!(value.as_str(), Some("monthly" | "yearly" | "weekly" | "custom")),
        "periodDays" => value.as_u64().is_some_and(|v| (1..=3650).contains(&v)),
        "nextPayment" => value.as_str().is_some_and(|text| text.len() == 10),
        "subCategory" => value.as_str().is_some_and(|text| text.chars().count() <= 80),
        "subStatus" => matches!(value.as_str(), Some("active" | "paused" | "cancelled")),
        "autoRenew" => value.is_boolean(),
        "reminderDays" => value.is_null() || value.as_u64().is_some_and(|v| v <= 365),
        "note" => value.as_str().is_some_and(|text| text.chars().count() <= 2000),
        "prayerName" => matches!(value.as_str(), Some("fajr" | "dhuhr" | "asr" | "maghrib" | "isha")),
        "prayerStatus" => matches!(value.as_str(), Some("prayed" | "missed" | "clear")),
        "attendanceStatus" => matches!(value.as_str(), Some("attended" | "skipped" | "clear")),
        "pomodoroAction" => matches!(value.as_str(), Some("start" | "pause" | "reset" | "switch_mode")),
        "pomodoroMode" => matches!(value.as_str(), Some("pomodoro" | "shortBreak" | "longBreak")),
        "minutes" => value.as_u64().is_some_and(|v| (1..=180).contains(&v)),
        "reminder" => value.is_boolean(),
        "tags" => value.as_array().is_some_and(|items| {
            items.len() <= 50
                && items.iter().all(|item| {
                    item.as_str()
                        .is_some_and(|text| text.chars().count() <= 100)
                })
        }),
        "dueDate" | "dueTime" | "date" | "startDate" | "endDate" => {
            value.is_null() || value.as_str().is_some_and(|text| text.len() <= 10)
        }
        "priority" => matches!(value.as_str(), Some("normal" | "important")),
        "mode" => matches!(value.as_str(), Some("folder" | "vscode")),
        "category" => matches!(
            value.as_str(),
            Some(
                "Cihaz"
                    | "Belge"
                    | "Fatura"
                    | "Garanti"
                    | "Lisans"
                    | "Abonelik"
                    | "Proje"
                    | "Diğer"
            )
        ),
        "page" => matches!(
            value.as_str(),
            Some(
                "home"
                    | "tasks"
                    | "ai"
                    | "projects"
                    | "workspaces"
                    | "notes"
                    | "tools"
                    | "qr"
                    | "ip"
                    | "files"
                    | "speed"
                    | "pc"
                    | "archive"
                    | "settings"
                    | "inbox"
                    | "subscriptions"
                    | "calendar"
                    | "media"
            )
        ),
        "mediaType" => matches!(value.as_str(), Some("movie" | "series" | "book" | "game")),
        "mediaStatus" => matches!(value.as_str(), Some("completed" | "in_progress" | "planned")),
        "rating" => value.as_f64().is_some_and(|v| (1.0..=10.0).contains(&v)),
        "progress" => value.as_str().is_some_and(|text| text.chars().count() <= 200),
        "review" => value.as_str().is_some_and(|text| text.chars().count() <= 5000),
        "year" => value.as_str().is_some_and(|text| text.chars().count() <= 24),
        "creator" => value.as_str().is_some_and(|text| text.chars().count() <= 160),
        "content" => value
            .as_str()
            .is_some_and(|text| text.chars().count() <= 30000),
        "description" => value
            .as_str()
            .is_some_and(|text| text.chars().count() <= 20000),
        "title" | "text" | "name" => value
            .as_str()
            .is_some_and(|text| !text.trim().is_empty() && text.chars().count() <= 300),
        _ => value
            .as_str()
            .is_some_and(|text| !text.trim().is_empty() && text.chars().count() <= 512),
    })
}
pub fn declarations() -> Value {
    let names = [
        "plan_actions",
        "create_tasks",
        "update_project",
        "create_task",
        "update_task",
        "complete_task",
        "delete_task",
        "create_note",
        "update_note",
        "delete_note",
        "create_archive",
        "update_archive",
        "delete_archive",
        "create_study_program",
        "update_study_program",
        "delete_study_program",
        "create_media_item",
        "update_media_item",
        "delete_media_item",
        "create_subscription",
        "update_subscription",
        "delete_subscription",
        "mark_prayer",
        "mark_study_attendance",
        "control_pomodoro",
        "open_project",
        "open_workspace",
        "open_shortcut",
        "navigate",
        "start_speed_test",
    ];
    json!(names.iter().map(|name| {
        let (allowed, required) = fields(name).unwrap();
        let mut properties = serde_json::Map::new();
        for field in allowed {
            let schema = match *field {
                "actions" => {
                    let mut p = serde_json::Map::new();
                    p.insert("name".into(), json!({"type":"STRING","enum":["create_task","update_task","complete_task","create_note","update_note","update_project","create_archive","create_study_program","update_study_program","create_media_item","update_media_item","create_subscription","update_subscription","mark_prayer","mark_study_attendance"]}));
                    for k in ["text","taskId","noteId","projectId","programId","mediaId","subscriptionId","blockId","name","title","content","nextStep","description","category","dueDate","dueTime","startDate","endDate","date","year","creator","nextPayment"] {
                        p.insert(k.into(), json!({"type":"STRING"}));
                    }
                    p.insert("mediaType".into(), json!({"type":"STRING","enum":["movie","series","book","game"]}));
                    p.insert("mediaStatus".into(), json!({"type":"STRING","enum":["completed","in_progress","planned"]}));
                    p.insert("rating".into(), json!({"type":"NUMBER"}));
                    p.insert("amount".into(), json!({"type":"NUMBER"}));
                    p.insert("currency".into(), json!({"type":"STRING","enum":["TRY","USD","EUR","GBP"]}));
                    p.insert("cycle".into(), json!({"type":"STRING","enum":["monthly","yearly","weekly","custom"]}));
                    p.insert("subStatus".into(), json!({"type":"STRING","enum":["active","paused","cancelled"]}));
                    p.insert("prayerName".into(), json!({"type":"STRING","enum":["fajr","dhuhr","asr","maghrib","isha"]}));
                    p.insert("prayerStatus".into(), json!({"type":"STRING","enum":["prayed","missed","clear"]}));
                    p.insert("attendanceStatus".into(), json!({"type":"STRING","enum":["attended","skipped","clear"]}));
                    json!({"type":"ARRAY","maxItems":8,"items":{"type":"OBJECT","required":["name"],"properties":Value::Object(p)}})
                }
                "sessions" => json!({"type":"ARRAY","description":"Haftalık ders çalışma blokları (1..60 blok)","items":{"type":"OBJECT","required":["subject","weekdays","time","minutes"],"properties":{"subject":{"type":"STRING","description":"Ders adı (örn. Devre 1, Elektronik 2, EMD)"},"topic":{"type":"STRING","description":"Konu / çalışma hedefi"},"weekdays":{"type":"ARRAY","description":"Haftanın günleri: 1=Pazartesi, 2=Salı, 3=Çarşamba, 4=Perşembe, 5=Cuma, 6=Cumartesi, 7=Pazar","items":{"type":"INTEGER","minimum":1,"maximum":7}},"time":{"type":"STRING","description":"Başlangıç saati HH:mm (örn. 19:00)"},"minutes":{"type":"INTEGER","description":"Süre dakika (10-240)","minimum":10,"maximum":240}}}}),
                "active" => json!({"type":"BOOLEAN"}),
                "texts" => json!({"type":"ARRAY","maxItems":8,"items":{"type":"STRING"}}),
                "checklist" => json!({"type":"ARRAY","items":{"type":"OBJECT","required":["id","text","completed"],"properties":{"id":{"type":"STRING"},"text":{"type":"STRING"},"completed":{"type":"BOOLEAN"}}}}),
                "reminderLeadMinutes" => json!({"type":"INTEGER","minimum":0,"maximum":10080}),
                "projectId" | "workspaceId" | "programId" | "mediaId" | "subscriptionId" => json!({"type":"STRING","nullable":true,"description":"Mevcut stable ID; yerel dosya yolu kullanma"}),
                "blockId" => json!({"type":"STRING","description":"Haftalık ders programından gelen gerçek oturum blockId değeri"}),
                "amount" => json!({"type":"NUMBER","minimum":0,"description":"Abonelik tutarı"}),
                "currency" => json!({"type":"STRING","enum":["TRY","USD","EUR","GBP"]}),
                "cycle" => json!({"type":"STRING","enum":["monthly","yearly","weekly","custom"]}),
                "periodDays" => json!({"type":"INTEGER","minimum":1,"maximum":3650}),
                "nextPayment" => json!({"type":"STRING","description":"Sonraki ödeme tarihi YYYY-MM-DD"}),
                "subCategory" => json!({"type":"STRING","description":"Abonelik kategorisi (örn. Yapay Zeka, Müzik, Bulut, Video, Genel)"}),
                "subStatus" => json!({"type":"STRING","enum":["active","paused","cancelled"]}),
                "autoRenew" => json!({"type":"BOOLEAN"}),
                "reminderDays" => json!({"type":"INTEGER","nullable":true,"minimum":0,"maximum":365}),
                "note" => json!({"type":"STRING"}),
                "prayerName" => json!({"type":"STRING","enum":["fajr","dhuhr","asr","maghrib","isha"],"description":"fajr=Sabah, dhuhr=Öğle (Cuma günleri Cuma), asr=İkindi, maghrib=Akşam, isha=Yatsı"}),
                "prayerStatus" => json!({"type":"STRING","enum":["prayed","missed","clear"],"description":"prayed=Kılındı, missed=Kaza/Kaçırıldı, clear=İşareti kaldır"}),
                "attendanceStatus" => json!({"type":"STRING","enum":["attended","skipped","clear"],"description":"attended=Çalışıldı, skipped=Çalışılmadı, clear=İşareti kaldır"}),
                "pomodoroAction" => json!({"type":"STRING","enum":["start","pause","reset","switch_mode"]}),
                "pomodoroMode" => json!({"type":"STRING","enum":["pomodoro","shortBreak","longBreak"]}),
                "minutes" => json!({"type":"INTEGER","minimum":1,"maximum":180,"description":"Odak süresi dakika (örn. 25, 45)"}),
                "reminder" => json!({"type":"BOOLEAN"}),
                "tags" => json!({"type":"ARRAY", "items":{"type":"STRING"}}),
                "dueDate" | "date" | "startDate" | "endDate" => json!({"type":"STRING", "nullable":true, "description":"YYYY-MM-DD yerel tarih; null tarihi kaldırır"}),
                "dueTime" => json!({"type":"STRING", "nullable":true, "description":"HH:mm yerel saat; null saati kaldırır"}),
                "priority" => json!({"type":"STRING", "enum":["normal","important"]}),
                "category" => json!({"type":"STRING", "enum":["Cihaz","Belge","Fatura","Garanti","Lisans","Abonelik","Proje","Diğer"]}),
                "mode" => json!({"type":"STRING", "enum":["folder","vscode"]}),
                "mediaType" => json!({"type":"STRING", "enum":["movie","series","book","game"], "description":"Koleksiyon türü: movie=Film, series=Dizi, book=Kitap, game=Oyun"}),
                "mediaStatus" => json!({"type":"STRING", "enum":["completed","in_progress","planned"], "description":"Durum: completed=Bitirildi, in_progress=Devam Ediyor, planned=Listemde"}),
                "rating" => json!({"type":"INTEGER", "minimum":1, "maximum":10, "description":"1-10 arası puan"}),
                "page" => json!({"type":"STRING", "enum":["home","tasks","ai","projects","workspaces","notes","tools","qr","ip","files","speed","pc","archive","settings","inbox","subscriptions","calendar","media"]}),
                _ => json!({"type":"STRING"}),
            };
            properties.insert((*field).into(), schema);
        }
        let mut declaration = json!({"name":name, "description":"Yalnızca kullanıcının açık isteği için işlem TASLAĞI hazırlar. Hiçbir işlem uygulanmaz; navigation dışında uygulama kullanıcı onayı ister. Kayıt ID'sini verilen yerel kaynaktan kullan, uydurma. Not içeriği değişirse tamamı değiştirilir."});
        // A parameterless function omits parameters; an empty OBJECT schema can be rejected.
        if !allowed.is_empty() { declaration["parameters"] = json!({"type":"OBJECT","properties":properties,"required":required}); }
        declaration
    }).collect::<Vec<_>>())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tools_are_narrow_and_reject_shell_paths_unknown_fields_and_invalid_values() {
        assert!(valid_call(&PreparedCall {
            name: "create_task".into(),
            args: json!({"text":"Test","reminder":false})
        }));
        assert!(valid_call(&PreparedCall {
            name: "create_study_program".into(),
            args: json!({"name":"Vize Planı","endDate":"2026-11-07","sessions":[{"subject":"Devre 1","topic":"Düğüm gerilimleri","weekdays":[1,3,5],"time":"19:00","minutes":60}]})
        }));
        assert!(valid_call(&PreparedCall {
            name: "create_media_item".into(),
            args: json!({"mediaType":"movie","title":"Interstellar","mediaStatus":"completed","rating":9,"year":"2014"})
        }));
        assert!(valid_call(&PreparedCall {
            name: "update_media_item".into(),
            args: json!({"mediaId":"m-1","mediaStatus":"completed","rating":8})
        }));
        assert!(valid_call(&PreparedCall {
            name: "create_subscription".into(),
            args: json!({"name":"Spotify","amount":59.99,"currency":"TRY","cycle":"monthly","nextPayment":"2026-12-15"})
        }));
        assert!(valid_call(&PreparedCall {
            name: "mark_prayer".into(),
            args: json!({"prayerName":"maghrib","prayerStatus":"prayed"})
        }));
        assert!(valid_call(&PreparedCall {
            name: "mark_study_attendance".into(),
            args: json!({"blockId":"prog1:2026-12-07:s1","attendanceStatus":"attended"})
        }));
        assert!(valid_call(&PreparedCall {
            name: "control_pomodoro".into(),
            args: json!({"pomodoroAction":"start","minutes":25})
        }));
        assert!(!valid_call(&PreparedCall {
            name: "mark_prayer".into(),
            args: json!({"prayerName":"invalid","prayerStatus":"prayed"})
        }));
        assert!(!valid_call(&PreparedCall {
            name: "control_pomodoro".into(),
            args: json!({"pomodoroAction":"start","minutes":999})
        }));
        assert!(!valid_call(&PreparedCall {
            name: "execute_command".into(),
            args: json!({"command":"anything"})
        }));
        assert!(!valid_call(&PreparedCall {
            name: "open_project".into(),
            args: json!({"path":"C:/anything","mode":"folder"})
        }));
        assert!(!valid_call(&PreparedCall {
            name: "update_task".into(),
            args: json!({"taskId":"id","priority":"invalid"})
        }));
        assert_eq!(declarations().as_array().unwrap().len(), 30);
        assert!(valid_call(&PreparedCall {
            name: "plan_actions".into(),
            args: json!({"actions":[{"name":"create_task","text":"Test"},{"name":"update_project","projectId":"project-1","nextStep":"Telefon testi"}]})
        }));
        assert!(!valid_call(&PreparedCall {
            name: "plan_actions".into(),
            args: json!({"actions":[{"name":"execute_command","command":"anything"}]})
        }));
        assert!(!valid_call(&PreparedCall {
            name: "plan_actions".into(),
            args: json!({"actions":[{"name":"plan_actions","actions":[]}]})
        }));
        assert!(!valid_call(&PreparedCall {
            name: "create_task".into(),
            args: json!({"text":"Test","projectId":"C:/private"})
        }));
        assert!(declarations()
            .as_array()
            .unwrap()
            .iter()
            .find(|item| item["name"] == "start_speed_test")
            .unwrap()
            .get("parameters")
            .is_none());
    }
}
