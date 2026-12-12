# 你的小星球 · 把今天寄给明天

六站，三段原创编曲，四支影片。产品内的「重看旅程」在本地按用户的四项评分播放。在这里，制作用的浏览器始终使用全新的临时上下文和演示数据。两者互相独立，网站不会加载宣传片或音轨文件。

## 画面与声音

| 时间（秒） | 玩法片 | 声音 |
| --- | --- | --- |
| 0–4 | 环绕星球，向泉水靠近 | 琴声和空气声 |
| 4–8 | 健康自评从 2 到 8，水色转清 | 水泡 |
| 8–12 | 工作从 2 到 7，风叶变慢，炊烟转白 | 风、木轴 |
| 12–16 | 娱乐从 4 到 9，背包放在座位旁，旅人看落日 | 延长弦音 |
| 16–20 | 一只萤火虫落在手心，灯从两端依次亮起 | 八个玻璃音 |
| 20–24 | 藤蔓抽芽，旅人把信递进红邮筒 | 萌芽、翻页 |
| 24–30 | 全景，随后出现 8 / 7 / 9 / 8 的样例明信片 | 收束和弦 |

10 秒短片的五个镜头为星球、泉水、工坊、长椅、星球，每两秒一镜。无字版保留完整六站、环境声和配乐，末尾继续看星球。声音用 NumPy 和 SciPy 合成，未引入第三方录音。画面使用项目模型及天空。玩法片和无字版有专门的镜头调度。示意滑杆只加在玩法片和短剪上，双生灯的暮色由游戏实时渲染。演示编号为 LD-0612，日期取生成当日。明信片使用产品导出函数，困扰、日记和 AI 追问内容均未传给出片程序。

## 在仓库根目录复现

需要 Python 3.12、Chromium、FFmpeg 和 ffprobe（带 libx264 和 AAC），以及 Noto Serif CJK 与 Noto Sans CJK 的 Regular 和 Bold 四个 TTC 文件。默认字体目录为 /usr/share/fonts/opentype/noto，中文简体字形索引为 2。也可以用 NOTO_DIR 指向同结构目录。已安装 Chromium 时可设 CHROMIUM_PATH 指向它的可执行文件。

```sh
python3 -m venv /tmp/planet-env
. /tmp/planet-env/bin/activate
python -m pip install -r promo/evening/requirements.txt
python -m playwright install chromium

run_dir=$(mktemp -d)
echo "$run_dir"
python promo/evening/score.py "$run_dir/audio"
python promo/evening/render.py "$run_dir/stills" --width 1080 --plates
python promo/evening/render.py "$run_dir/stills" --width 1920 --landscape
python promo/evening/press.py "$run_dir/stills" "$run_dir/art"
python promo/evening/compose.py "$run_dir/frames" "$run_dir/stills" "$run_dir/audio" "$run_dir/proof" --preview
python promo/evening/render.py "$run_dir/frames" --width 576 --fps 24
python promo/evening/compose.py "$run_dir/frames" "$run_dir/stills" "$run_dir/audio" "$run_dir/video"
python promo/evening/check.py "$run_dir/video"
```

每个 3D 镜头都由 Three.js 按固定时间步进，构图样张与宽屏图单独以目标尺寸渲染。演示视频用 576 × 1024 的三维画面放大，中文与指示器直接按 1080 × 1920 合成。要制作原生全高清三维底片，可将最后一次 render.py 的宽度改成 1080，帧率保持 24。更换宽度前另建输出目录。只检查某一镜可加 `--shots 4 --sample`，采集该镜头首、中、尾三帧。完整渲染按顺序拍摄，单镜重拍时树叶、云和粒子的相位可能与整条渲染略有差异。

输出的 Planet-30s、Planet-10s、Planet-Quiet 均为 9∶16 H.264 / AAC。加 `--version short` 可单独导出短片。压缩前音源分别为 score.wav 和 score-short.wav。静态物料包括八张有序的 3∶4 图文、一张长椅替换封面、两张竖版封面及一张横版主视觉。请把视频、图片和音频保存在工作目录，仓库只保留制作程序。

## 组装离线放映页

在仓库根目录用 esbuild 合并资源和完整问卷。离线版本会禁用网络接口与 AI 按钮。将生成的 H5 作为第四个参数传入。页面会在本地相对路径下读取三支短片、两版原声、所有图文和发布文案，未接入任何外部统计。单独修改影片或文案后，可再次打包。

```sh
npm install --prefix "$run_dir/deps" esbuild@0.28.2 @fontsource/noto-serif-sc@5.3.1
python promo/evening/offline.py "$run_dir/Planet-Evening.html" "$run_dir/deps"
python promo/evening/bundle.py "$run_dir/video" "$run_dir/art" "$run_dir/audio" "$run_dir/Planet-Evening.html" "$run_dir/release"
```

解压后用浏览器打开 Planet-Press 目录里的 index.html。请保留相邻的资源目录。

## 长椅实景《山顶，天黑以前》

10 秒的连续竖屏镜头从「看晚霞」进入。前 1.2 秒让旅人坐定，接着把天色从 8% 拨到星夜。第 173 帧轻点天空，声像随流星向左划过。片中没有叠字、按钮或个人答题信息。吉他、风声、鸟声与虫鸣由程序合成。该配乐只用于成片，游戏中保留原先能随交互变化的音效。

在上面的制作环境中运行以下命令。默认以 576 × 1024 渲染 240 帧，再放大输出 1080 × 1920。需要原尺寸渲染可给第一条命令加上 `--width 1080`。固定时钟仅注入本机录制页，线上游戏照常按设备帧率运行。

```sh
python promo/evening/afterglow.py "$run_dir/bench"
python promo/evening/afterglow_score.py "$run_dir/bench.wav"
ffmpeg -framerate 24 -i "$run_dir/bench/%04d.jpg" -i "$run_dir/bench.wav" \
  -vf 'scale=1080:1920:flags=lanczos:in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p' \
  -colorspace bt709 -color_primaries bt709 -color_trc bt709 \
  -c:v libx264 -crf 16 -preset fast -c:a aac -b:a 192k -movflags +faststart "$run_dir/Planet-Afterglow.mp4"
```

完整放映页可在上述 `bundle.py` 命令末尾追加 `--dusk "$run_dir/Planet-Afterglow.mp4" --dusk-score "$run_dir/bench.wav" --wallpapers "$run_dir/wallpapers"`。壁纸可在游戏里把「看晚霞」的时间分别拨至 8%、47%、100%，最后一张点亮流星后存图。按顺序命名为 Honey.png、Rose.png、Night.png。三个参数均可单独省略。

组装时可加 `--prints /path/to/exports`，在放映页展示同一颗星球的三种明信片，点击即可下载。请用演示数据依次选择「信纸」「星夜」「纯景」并保存为 `paper.png`、`night.png`、`view.png`。只使用导出的正面原图，不放入含有留言的截图。
