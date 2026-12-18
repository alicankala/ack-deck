    use super::*;
    #[test]
    fn response_test_rejects_empty_or_thought_only_success_and_thinking_is_model_scoped() {
        for value in [
            json!({"candidates":[]}),
            json!({"candidates":[{"content":{"parts":[{"text":"internal","thought":true}]}}]}),
        ] {
            assert!(decode_reply(value, false, "fixture-key", None).is_err());
        }
        let mut payload = json!({"generationConfig":{"maxOutputTokens":2048}});
        thinking_settings(&mut payload, "gemini-3.8-flash", true);
        assert_eq!(
            payload["generationConfig"]["thinkingConfig"]["thinkingLevel"],
            "low"
        );
        thinking_settings(&mut payload, "gemini-3.8-flash", false);
        assert_eq!(
            payload["generationConfig"]["thinkingConfig"]["thinkingLevel"],
            "medium"
        );
        let mut lite = json!({"generationConfig":{}});
        thinking_settings(&mut lite, "gemini-3.5-flash-lite", false);
        assert!(lite["generationConfig"]["thinkingConfig"].is_null());
    }
    #[test]
    fn temporary_server_errors_retry_once_but_quota_and_permission_errors_do_not() {
        use std::io::{Read, Write};
        for statuses in [vec![503, 200], vec![429], vec![403]] {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let url = format!("http://{}", listener.local_addr().unwrap());
            let expected = statuses.len();
            let last = *statuses.last().unwrap();
            let server = std::thread::spawn(move || {
                for status in statuses {
                    let (mut stream, _) = listener.accept().unwrap();
                    stream
                        .set_read_timeout(Some(Duration::from_secs(5)))
                        .unwrap();
                    let mut buffer = [0u8; 4096];
                    let _ = stream.read(&mut buffer).unwrap();
                    write!(stream,"HTTP/1.1 {status} Response\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{{}}").unwrap();
                }
                expected
            });
            let response = tokio::runtime::Runtime::new()
                .unwrap()
                .block_on(generate_at(
                    &url,
                    "fixture-key",
                    &json!({}),
                    Duration::from_secs(5),
                ))
                .unwrap();
            assert_eq!(response.status().as_u16(), last);
            assert_eq!(server.join().unwrap(), expected);
        }
    }
    #[test]
    #[ignore = "Explicit live API test using the existing native credential; no personal context"]
    fn live_read_tool_calling_round_trip() {
        tokio::runtime::Runtime::new().unwrap().block_on(async {
            let key = require_key().expect("Native credential unavailable");
            let run_case = |model_name: &str, prompt: &str, expect_tool: bool| {
                let key = key.clone();
                let model_name = model_name.to_string();
                let prompt = prompt.to_string();
                async move {
                    let messages = vec![ChatMessage { role: ChatRole::User, text: prompt.clone() }];
                    let mut payload = chat_payload(&messages, &[], &key).unwrap();
                    payload["systemInstruction"]["parts"].as_array_mut().unwrap().push(json!({"text":"Kullanıcının yerel zamanı: 2026-12-18 01:05."}));
                    payload["tools"] = json!([{ "functionDeclarations": read_tool_declarations() }]);
                    thinking_settings(&mut payload, &model_name, false);
                    let mut called_any = false;
                    let mut final_text = String::new();
                    for round in 1..=4 {
                        let res = generate_at(&endpoint(&model_name, true), &key, &payload, Duration::from_secs(60)).await.expect("Network failed");
                        let status = res.status();
                        assert!(status.is_success(), "[{model_name}] Round {round} HTTP {status}: {}", res.text().await.unwrap_or_default());
                        let reply = decode_reply(res.json().await.unwrap(), true, &key, Some(model_name.clone())).expect("Decode failed");
                        let names: Vec<&str> = reply.tool_calls.iter().map(|c| c.name.as_str()).collect();
                        let has_sig = reply.model_content.as_ref().map(|c| c.to_string().contains("thoughtSignature")).unwrap_or(false);
                        println!("[{model_name}] R{round} prompt={prompt:?} -> tools={names:?} sig={has_sig} text_len={}", reply.text.len());
                        if reply.tool_calls.is_empty() {
                            final_text = reply.text;
                            break;
                        }
                        called_any = true;
                        let model_turn = reply.model_content.expect("Missing model_content");
                        let resp_parts: Vec<Value> = reply.tool_calls.iter().map(|call| {
                            let mut fr = json!({"name": call.name, "response": {"ok": true, "openTasks": [{"title": "Sunumu hazırla", "priority": "high", "due": "2026-12-18"}], "watchedMoviesIn2026": 7}});
                            if let Some(id) = &call.id { fr["id"] = json!(id); }
                            json!({"functionResponse": fr})
                        }).collect();
                        let valid_turns = validate_tool_turns(&[model_turn, json!({"role": "user", "parts": resp_parts})], &key).expect("validate_tool_turns failed");
                        payload["contents"].as_array_mut().unwrap().extend(valid_turns);
                    }
                    println!("[{model_name}] Final: {}", final_text.chars().take(180).collect::<String>());
                    assert!(!final_text.is_empty(), "[{model_name}] Empty final reply");
                    assert_eq!(called_any, expect_tool, "[{model_name}] Unexpected tool usage for {prompt:?}");
                }
            };
            run_case(crate::gemini_models::FAST_MODEL, "Merhaba, tek cümleyle selam ver.", false).await;
            run_case(crate::gemini_models::FAST_MODEL, "Bugün ne yapmam lazım? Görevlerime bir bak.", true).await;
            run_case(crate::gemini_models::FAST_MODEL, "Bu yıl kaç film izledim?", true).await;
            run_case(crate::gemini_models::POWERFUL_MODEL, "Bugün ne yapmam lazım? Görevlerime bir bak.", true).await;
            // Test mid-loop fallback: Powerful Turn 1 -> stripped fallback to Fast Turn 2
            let messages = vec![ChatMessage { role: ChatRole::User, text: "Görevlerimi kısaca özetle.".into() }];
            let mut payload = chat_payload(&messages, &[], &key).unwrap();
            payload["tools"] = json!([{ "functionDeclarations": read_tool_declarations() }]);
            thinking_settings(&mut payload, crate::gemini_models::POWERFUL_MODEL, false);
            let r1 = generate_at(&endpoint(crate::gemini_models::POWERFUL_MODEL, true), &key, &payload, Duration::from_secs(60)).await.unwrap();
            assert!(r1.status().is_success());
            let rep1 = decode_reply(r1.json().await.unwrap(), true, &key, None).unwrap();
            if let Some(mt) = rep1.model_content {
                let parts: Vec<Value> = rep1.tool_calls.iter().map(|c| {
                    let mut fr = json!({"name": c.name, "response": {"ok": true, "tasks": [{"title": "Test görevi"}]}});
                    if let Some(id) = &c.id { fr["id"] = json!(id); }
                    json!({"functionResponse": fr})
                }).collect();
                payload["contents"].as_array_mut().unwrap().extend(validate_tool_turns(&[mt, json!({"role": "user", "parts": parts})], &key).unwrap());
                thinking_settings(&mut payload, crate::gemini_models::FAST_MODEL, false);
                let r2 = generate_at(&endpoint(crate::gemini_models::FAST_MODEL, true), &key, &payload, Duration::from_secs(60)).await.unwrap();
                let st2 = r2.status();
                println!("[fallback 3.8->3.5-lite] HTTP {st2}");
                assert!(st2.is_success(), "Fallback failed HTTP {st2}: {}", r2.text().await.unwrap_or_default());
                let rep2 = decode_reply(r2.json().await.unwrap(), true, &key, None).unwrap();
                println!("[fallback 3.8->3.5-lite] Reply: {}", rep2.text.chars().take(120).collect::<String>());
            }
        });
    }
    #[test]
    fn replies_allow_only_read_tools_and_preserve_thought_signatures() {
        let secret = "fake-private-credential";
        let allowed = json!({
            "candidates": [{
                "content": {
                    "role": "model",
                    "parts": [
                        {"text": "thinking", "thought": true},
                        {"functionCall": {"id": "c1", "name": "query_collection", "args": {"query": secret}}, "thoughtSignature": "sig-abc"}
                    ]
                }
            }]
        });
        let reply = decode_reply(allowed, true, secret, Some("gemini-3.8-flash".into())).unwrap();
        assert_eq!(reply.tool_calls.len(), 1);
        assert_eq!(reply.tool_calls[0].name, "query_collection");
        assert!(!serde_json::to_string(&reply).unwrap().contains(secret));
        assert_eq!(
            reply.model_content.as_ref().unwrap()["parts"][1]["thoughtSignature"],
            "sig-abc"
        );
        // Unsolicited calls when tools are disabled must fail
        let unsolicited = json!({"candidates":[{"content":{"parts":[{"functionCall":{"name":"query_collection","args":{}}}]}}]});
        assert!(decode_reply(unsolicited, false, secret, None).is_err());
        // Write or shell tools must be rejected even when allow_tools=true
        for forbidden_name in ["create_note", "execute_command", "start_speed_test"] {
            let forbidden = json!({"candidates":[{"content":{"parts":[{"functionCall":{"name":forbidden_name,"args":{}}}]}}]});
            assert!(decode_reply(forbidden, true, secret, None).is_err());
        }
    }
    #[test]
    fn context_is_allowlisted_bounded_and_does_not_include_the_credential() {
        let fake_secret = "test-secret-not-a-real-key";
        let messages = vec![ChatMessage {
            role: ChatRole::User,
            text: "PC durumum nasıl?".into(),
        }];
        let context = vec![AckContext {
            source: AckSource::Tasks,
            data: format!("Görev 10%; {fake_secret}"),
        }];
        let payload = chat_payload(&messages, &context, fake_secret).unwrap();
        assert!(!payload.to_string().contains(fake_secret));
        assert!(payload["systemInstruction"].is_object());
        assert!(payload.get("tools").is_none());
        assert!(
            serde_json::from_value::<AckContext>(json!({"source":"credentials","data":"x"}))
                .is_err()
        );
        assert!(chat_payload(
            &messages,
            &[AckContext {
                source: AckSource::Notes,
                data: "x".repeat(16001)
            }],
            fake_secret
        )
        .is_err());
    }
    #[test]
    fn provider_errors_distinguish_model_access_quota_feature_timeout_and_server_failure() {
        assert!(classify_api_error(StatusCode::NOT_FOUND, "NOT_FOUND")
            .contains("modeli kullanılamıyor"));
        assert!(
            classify_api_error(StatusCode::FORBIDDEN, "PERMISSION_DENIED").contains("erişim yok")
        );
        assert!(
            classify_api_error(StatusCode::TOO_MANY_REQUESTS, "RESOURCE_EXHAUSTED")
                .contains("kotası")
        );
        assert!(
            classify_api_error(StatusCode::BAD_REQUEST, "INVALID_ARGUMENT")
                .contains("desteklenmiyor")
        );
        assert!(
            classify_api_error(StatusCode::GATEWAY_TIMEOUT, "DEADLINE_EXCEEDED")
                .contains("zaman aşımına")
        );
        assert!(
            classify_api_error(StatusCode::SERVICE_UNAVAILABLE, "UNAVAILABLE")
                .contains("şu anda yanıt vermiyor")
        );
    }
