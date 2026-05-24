# Early Warning System (EWS Nexus)

Multi-phase ML training pipeline plus a live Flask dashboard that fuses vision, time-series, NLP, and geospatial clustering signals into a single disaster risk score.

## Project structure

```
pafinal/
├── README.md
├── requirements.txt
├── models/                          # Exported artifacts for dashboard (run export script)
├── scripts/
│   ├── export_models.py             # Train/export NLP + clustering + RF from tabular data
│   └── validate_pipeline.py         # Health check for data, notebooks, models, fusion
├── ews_pipeline/                    # Live dashboard (EWS Nexus)
│   ├── app.py
│   ├── fusion_engine.py
│   ├── ingestion.py
│   ├── config.py
│   ├── templates/index.html
│   └── inference/                   # CNN, LSTM, NLP, cluster, GAN loaders
└── EWS_Training_Pipeline/
    ├── Phase_1_Data_Collection/      # Earthquake CSV EDA + preprocessing
    ├── Phase_2_Classification/       # NB, BBN, Random Forest, SVM
    ├── Phase_3_Clustering/           # K-Means, Hierarchical, Spectral, GMM
    ├── Phase_4_Computer_Vision_LSTM/ # CNN, VGG16, encoder-decoder, DCGAN (needs image dataset)
    ├── Phase_5_NLP_Text_Pipeline/    # Disaster tweets NLP
    └── Phase_6_GAN_Damage_Synthesis/ # GAN docs only (duplicate notebook removed)
```

## Run order (training notebooks)

| Step | Notebook | Goal | Key output |
|------|----------|------|------------|
| 1 | `01_Data_Exploration.ipynb` | Clean Nepal 2015 building data | `eq2015_processed*.csv` |
| 2 | `02_Classification.ipynb` | Predict `damage_grade` | ~84% RF accuracy (in-notebook) |
| 3 | `03_Clustering.ipynb` | Unsupervised structure | Silhouette / DB / CH metrics |
| 4 | `04_Image_Video_Deep_Learning.ipynb` | Image disaster classes | `.h5` models (external dataset required) |
| 5 | `05_NLP_Pipeline.ipynb` | Tweet disaster detection | TF-IDF, Word2Vec, classifiers |
| — | `06_GAN_Synthesis.ipynb` | **Skip** (duplicate of Phase 4) | — |

## Integrate training → dashboard

```bash
# From project root
pip install -r requirements.txt
python scripts/export_models.py
python scripts/validate_pipeline.py

cd ews_pipeline
python app.py
```

Open http://localhost:5000 — the header shows how many models are **live** vs **mock**.

### Dashboard — Model Playground & Agent

| Tab | Model | Input |
|-----|-------|--------|
| **Agent AI** | Orchestrator | Natural language + optional image/coords/features |
| **NLP** | Naive Bayes (Phase 5) | Tweet text → disaster / not disaster |
| **Classification** | Random Forest (Phase 2, ~84%) | Building JSON or `key=value` text → damage grade |
| **CNN Image** | CNN (Phase 4) | Upload image → Cyclone/Earthquake/Flood/Wildfire |
| **Clustering** | K-Means (Phase 3) | Lat, lon, magnitude → zone + danger |
| **GAN Preview** | DCGAN (Phase 4) | Optional image → damage preview |
| **Full Fusion** | All models weighted | Text + image + coords → alert level |

API endpoints: `/api/agent`, `/api/predict/nlp`, `/api/predict/classification`, `/api/predict/image`, `/api/predict/cluster`, `/api/predict/gan`, `/api/predict/fusion`

### What `export_models.py` creates

| File | Source | Used by |
|------|--------|---------|
| `models/nb_model.pkl` | Phase 5 `train.csv` | NLP inference (15% fusion weight) |
| `models/kmeans.pkl` | Phase 1 sample (geo zones) | Cluster inference (10% weight) |
| `models/kmeans_building.pkl` | Building features | Offline analysis |
| `models/rf_damage_grade.pkl` | Phase 2-style RF | Optional tabular scoring |
| `models/manifest.json` | Export metrics | `/api/system_status` |

CNN / LSTM / GAN still need Phase 4 weights copied into `models/` (`cnn_best.h5`, `lstm_model.pt`, `dcgan_generator.h5`) after training with the external image dataset.

## Performance notes

- **Spectral clustering** was slow (~14 min) because it ran on full one-hot features. Phase 3 now uses **30 PCA components** and a shorter gamma sweep (~1–3 min expected).
- **Phase 3** `SAMPLE_SIZE = 2500` keeps hierarchical + spectral tractable.
- **Phase 5** is long by design (LDA, HMM, Word2Vec); run sections as needed.

## Fusion formula (dashboard)

`P = 0.40×CNN + 0.35×LSTM + 0.15×NLP + 0.10×Cluster`

Thresholds: Normal &lt; 0.30, Watch, Warning, Alert ≥ 0.80.

## External dependencies

- **Vision training**: dataset is auto-detected from either `EWS_Training_Pipeline/Phase_4_Computer_Vision_LSTM/dataset/` (bundled) or `Natural_Disasters_Analysis_And_Classification-main/Project Files/dataset/` (external)
- **spaCy**: `python -m spacy download en_core_web_sm` (for Phase 5)

## Removed files (cleanup)

- `temp_class.py` — orphan duplicate of Phase 2
- `06_GAN_Synthesis.ipynb` — 5MB duplicate of Phase 4 (broken `train_set` path)
- `Phase_1/` — orphan folder with wrong paths
- `Natural-Language-Processing-with-Disaster-Tweets-main/` — empty duplicate (JSON files live in Phase 5)
