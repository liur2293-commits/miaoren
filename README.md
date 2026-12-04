# 秒認

個人用的單字練習網頁（iPhone Safari，加入主畫面使用）。

- 單字與例句資料加密存放在 `data/bundle.bin`，需要密碼才能使用。
- 進度只存在使用者自己的裝置（IndexedDB），沒有伺服器、不收集資料。
- 排程：[ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs)（MIT）；動畫：[GSAP](https://gsap.com)（GSAP Standard License）。
- 發音由 [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M)（Apache-2.0）在本機生成。

開發：`npm test` 執行單元測試；`tools/` 內是資料建置與發音生成腳本（需要私有資料夾，不在此 repo 中）。
