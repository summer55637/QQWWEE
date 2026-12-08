# 希望倖存者｜戰鬥輔助

目前版本：**2.5.1**

## 安裝

1. 瀏覽器先安裝 Tampermonkey。
2. 開啟下方安裝網址。
3. 在 Tampermonkey 安裝頁按「安裝」。

**安裝網址：**  
https://raw.githubusercontent.com/summer55637/QQWWEE/main/seal-survivors-helper.user.js

## 自動更新

外掛已設定 `@updateURL` 和 `@downloadURL`。Tampermonkey 會依自己的更新檢查週期，從 GitHub 檢查並下載新版本。

如果你原本使用的是沒有更新網址的舊版，請先透過上面的安裝網址安裝一次，讓 Tampermonkey 記住更新來源。之後就不必每次手動重新安裝。

## 遊戲更新時的注意事項

自動更新代表：**新版外掛發布到這個倉庫後，Tampermonkey 可以自動下載。**

如果遊戲改了內部程式，導致外掛功能失效，仍需要先分析新遊戲版本並修正外掛，再把新版發布到這裡；外掛無法自行猜出正確修法。

## 版本紀錄

- **2.5.1**：新增戰鬥核心 `game.bundle.js` 變動偵測；加速倍率擴充至 1～10 倍；保留 2.5.0 自動更新來源及原有功能。
- **2.5.0**：加入 GitHub 固定更新來源；保留 2.4.4 的戰鬥功能。

## 專案維護備註

長期開發基準、既有資料脈絡、升版原則與發布流程請看 [PROJECT_NOTES.md](./PROJECT_NOTES.md)。每次維護前先讀取這份備註，避免重複詢問已提供的資料。
