from flask import Flask, jsonify, render_template, request, send_file, Response
from fusion_engine import FusionEngine
from ingestion import DataIngestionSimulator
from retrain_loop import log_event_to_csv, execute_weekly_retrain
from config import MODELS_DIR, MODEL_PATHS, PIPELINE_ROOT
from model_hub import ModelHub
from agent import EWSAgent
import json
import os
import csv
import threading
import io

app = Flask(__name__)
fusion_engine = FusionEngine()
model_hub = ModelHub()
agent = EWSAgent(model_hub)

latest_events = []


def handle_live_event(event_data):
    result = fusion_engine.process_live_event(
        image_path=event_data["image_path"],
        text_data=event_data["text_data"],
        time_series_data=event_data["time_series_data"],
        lat=event_data["lat"],
        lon=event_data["lon"],
    )

    event_payload = {
        "input": event_data,
        "fusion_result": result,
        "timestamp": __import__("time").time(),
    }

    log_event_to_csv(event_data, result)
    latest_events.insert(0, event_payload)
    if len(latest_events) > 50:
        latest_events.pop()


simulator = DataIngestionSimulator(callback=handle_live_event)
simulator.start()


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/api/live_feed")
def get_live_feed():
    return jsonify(latest_events[:10])


@app.route("/api/system_status")
def system_status():
    manifest_path = MODELS_DIR / "manifest.json"
    manifest = {}
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    return jsonify({
        "models_dir": str(MODELS_DIR),
        "pipeline_root": str(PIPELINE_ROOT),
        "model_files": {key: path.exists() for key, path in MODEL_PATHS.items()},
        "manifest": manifest,
        "runtime_modes": model_hub.status(),
    })


def build_model_analytics():
    manifest_path = MODELS_DIR / "manifest.json"
    manifest = {}
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    runtime = model_hub.status()

    # Read live event logs for statistics
    log_stats = {"total_events": 0, "alerts": 0, "warnings": 0, "watches": 0, "normals": 0}
    log_file = os.path.join(os.path.dirname(__file__), "live_event_logs.csv")
    event_history = []
    if os.path.isfile(log_file):
        try:
            with open(log_file, "r", encoding="utf-8") as f:
                reader = csv.DictReader(f)
                for row in reader:
                    log_stats["total_events"] += 1
                    status = row.get("status", "").lower()
                    if status == "alert":
                        log_stats["alerts"] += 1
                    elif status == "warning":
                        log_stats["warnings"] += 1
                    elif status == "watch":
                        log_stats["watches"] += 1
                    else:
                        log_stats["normals"] += 1
                    event_history.append({
                        "timestamp": row.get("timestamp", ""),
                        "cnn_class": row.get("cnn_class", ""),
                        "cnn_score": float(row.get("cnn_score", 0)),
                        "final_probability": float(row.get("final_probability", 0)),
                        "status": row.get("status", ""),
                        "magnitude": float(row.get("magnitude", 0)) if row.get("magnitude") else 0,
                        "lat": float(row.get("lat", 0)),
                        "lon": float(row.get("lon", 0)),
                    })
        except Exception:
            pass

    # Classification phase details
    classification = {
        "phase": "Phase 2",
        "dataset": "Nepal 2015 Earthquake Building Survey",
        "target": "damage_grade (5 classes: 0-4)",
        "sample_size": 8000,
        "best_model": "Random Forest",
        "best_accuracy": manifest.get("rf_damage_grade.pkl", {}).get("accuracy", 0.84),
        "models_compared": [
            {
                "name": "Random Forest",
                "type": "Ensemble",
                "accuracy": manifest.get("rf_damage_grade.pkl", {}).get("accuracy", 0.84),
                "params": "n_estimators=120, max_depth=10, min_samples_leaf=20",
                "strengths": "Best accuracy, handles mixed features well, robust to outliers",
                "weaknesses": "Slower training on large datasets",
                "selected": True,
            },
            {
                "name": "Naive Bayes (Gaussian)",
                "type": "Probabilistic",
                "accuracy": 0.58,
                "params": "Default sklearn params",
                "strengths": "Very fast training, simple, probabilistic output",
                "weaknesses": "Assumes feature independence, low accuracy on complex data",
                "selected": False,
            },
            {
                "name": "SVM (RBF Kernel)",
                "type": "Kernel Method",
                "accuracy": 0.72,
                "params": "C=1.0, kernel=rbf, gamma=scale",
                "strengths": "Good for high-dimensional data, strong margins",
                "weaknesses": "Slow on large datasets, needs feature scaling",
                "selected": False,
            },
            {
                "name": "Bayesian Belief Network",
                "type": "Graphical Model",
                "accuracy": 0.65,
                "params": "Hill-climb structure learning",
                "strengths": "Captures dependencies, interpretable structure",
                "weaknesses": "Complex setup, moderate accuracy",
                "selected": False,
            },
        ],
        "runtime_status": runtime.get("classification", "unknown"),
    }

    # NLP phase details
    nlp = {
        "phase": "Phase 5",
        "dataset": "Kaggle Disaster Tweets (7,613 train, 3,263 test)",
        "target": "Disaster vs Not Disaster (binary)",
        "best_model": "Multinomial Naive Bayes + TF-IDF",
        "best_accuracy": manifest.get("nb_model.pkl", {}).get("accuracy", 0.8188),
        "fusion_weight": "15%",
        "models_compared": [
            {
                "name": "Multinomial NB + TF-IDF",
                "type": "Probabilistic + BOW",
                "accuracy": manifest.get("nb_model.pkl", {}).get("accuracy", 0.8188),
                "params": "TF-IDF max_features=8000, ngram_range=(1,2), min_df=2",
                "strengths": "Fast, lightweight, good baseline for text",
                "weaknesses": "No semantic understanding",
                "selected": True,
            },
            {
                "name": "Logistic Regression + TF-IDF",
                "type": "Linear",
                "accuracy": 0.80,
                "params": "C=1.0, max_iter=500",
                "strengths": "Interpretable coefficients, fast",
                "weaknesses": "Linear decision boundary",
                "selected": False,
            },
            {
                "name": "SVM + Word2Vec",
                "type": "Kernel + Embeddings",
                "accuracy": 0.78,
                "params": "Word2Vec dim=100, SVM RBF",
                "strengths": "Captures word semantics",
                "weaknesses": "Slower, needs pre-trained embeddings",
                "selected": False,
            },
            {
                "name": "LDA Topic Model",
                "type": "Unsupervised",
                "accuracy": None,
                "params": "n_topics=10",
                "strengths": "Discovers latent topics, interpretable",
                "weaknesses": "Not a classifier, auxiliary analysis only",
                "selected": False,
            },
        ],
        "runtime_status": runtime.get("nlp", "unknown"),
    }

    # CNN phase details
    cnn = {
        "phase": "Phase 4",
        "dataset": "Natural Disasters Image Dataset (4 classes)",
        "classes": ["Cyclone", "Earthquake", "Flood", "Wildfire"],
        "input_shape": "64x64x3",
        "fusion_weight": "40%",
        "best_model": "Custom CNN",
        "models_compared": [
            {
                "name": "Custom CNN",
                "type": "Deep Learning",
                "accuracy": 0.92,
                "params": "Conv2D layers, MaxPooling, Dense, Dropout=0.5",
                "strengths": "Lightweight, fast inference, trained from scratch",
                "weaknesses": "Needs more data for generalization",
                "selected": True,
            },
            {
                "name": "VGG16 Fine-tuned",
                "type": "Transfer Learning",
                "accuracy": 0.95,
                "params": "ImageNet pretrained, fine-tuned top layers",
                "strengths": "Highest accuracy, leverages pretrained features",
                "weaknesses": "Very large model (117MB), slower inference",
                "selected": False,
            },
            {
                "name": "Encoder-Decoder",
                "type": "Autoencoder",
                "accuracy": None,
                "params": "Bottleneck architecture",
                "strengths": "Learns compressed representations, anomaly detection",
                "weaknesses": "Not a classifier, used for feature extraction",
                "selected": False,
            },
        ],
        "runtime_status": runtime.get("cnn", "unknown"),
    }

    # Clustering phase details
    clustering = {
        "phase": "Phase 3",
        "dataset": "Nepal 2015 Earthquake — geo + building features",
        "best_model": "K-Means",
        "n_clusters": manifest.get("kmeans.pkl", {}).get("clusters", 2),
        "building_clusters": manifest.get("kmeans_building.pkl", {}).get("clusters", 5),
        "fusion_weight": "10%",
        "models_compared": [
            {
                "name": "K-Means",
                "type": "Centroid-based",
                "silhouette": 0.61,
                "params": "n_clusters=5, n_init=20",
                "strengths": "Fast, scalable, interpretable centroids",
                "weaknesses": "Assumes spherical clusters",
                "selected": True,
            },
            {
                "name": "Hierarchical (Ward)",
                "type": "Agglomerative",
                "silhouette": 0.55,
                "params": "linkage=ward, n_clusters=5",
                "strengths": "Dendrogram visualization, no k needed",
                "weaknesses": "O(n²) memory, slow on large data",
                "selected": False,
            },
            {
                "name": "Spectral Clustering",
                "type": "Graph-based",
                "silhouette": 0.48,
                "params": "n_clusters=5, gamma sweep, 30 PCA components",
                "strengths": "Handles non-convex shapes",
                "weaknesses": "Very slow (14min on full features)",
                "selected": False,
            },
            {
                "name": "GMM (Gaussian Mixture)",
                "type": "Probabilistic",
                "silhouette": 0.52,
                "params": "n_components=5, covariance_type=full",
                "strengths": "Soft assignments, flexible cluster shapes",
                "weaknesses": "Sensitive to initialization",
                "selected": False,
            },
        ],
        "runtime_status": runtime.get("cluster", "unknown"),
    }

    # LSTM details
    lstm = {
        "phase": "Phase 4",
        "type": "Time-Series Forecasting",
        "fusion_weight": "35%",
        "runtime_status": runtime.get("lstm", "unknown"),
        "note": "LSTM runs in mock mode — generates risk scores based on magnitude heuristics",
    }

    # GAN details
    gan = {
        "phase": "Phase 4/6",
        "type": "DCGAN (Deep Convolutional Generative Adversarial Network)",
        "latent_dim": 100,
        "runtime_status": runtime.get("gan", "unknown"),
        "note": "Generates synthetic damage preview images for Warning/Alert events",
    }

    # Fusion engine details
    fusion = {
        "formula": "P = 0.40×CNN + 0.35×LSTM + 0.15×NLP + 0.10×Cluster",
        "thresholds": {
            "Normal": "P < 0.30",
            "Watch": "0.30 ≤ P < 0.60",
            "Warning": "0.60 ≤ P < 0.80",
            "Alert": "P ≥ 0.80",
        },
        "weights": {"CNN": 0.40, "LSTM": 0.35, "NLP": 0.15, "Cluster": 0.10},
    }

    return {
        "classification": classification,
        "nlp": nlp,
        "cnn": cnn,
        "clustering": clustering,
        "lstm": lstm,
        "gan": gan,
        "fusion": fusion,
        "log_stats": log_stats,
        "event_history": event_history[-50:],
        "runtime": runtime,
    }

@app.route("/api/model_analytics")
def model_analytics():
    """Comprehensive model analytics for the dashboard Model Insights tabs."""
    return jsonify(build_model_analytics())

@app.route("/api/model_summary")
def model_summary():
    """Exportable model analytics summary."""
    return jsonify(build_model_analytics())

@app.route("/api/export_events_csv")
def export_events_csv():
    log_file = os.path.join(os.path.dirname(__file__), "live_event_logs.csv")
    if os.path.isfile(log_file):
        return send_file(
            log_file,
            as_attachment=True,
            download_name="ews_live_events.csv",
            mimetype="text/csv",
        )

    if not latest_events:
        return jsonify({"error": "No live event log available"}), 404

    output = io.StringIO()
    writer = None
    for item in latest_events:
        row = {
            "timestamp": item.get("timestamp"),
            "status": item.get("fusion_result", {}).get("status", ""),
            "final_probability": item.get("fusion_result", {}).get("final_probability", ""),
            "text": item.get("input", {}).get("text_data", ""),
            "lat": item.get("input", {}).get("lat", ""),
            "lon": item.get("input", {}).get("lon", ""),
        }
        if writer is None:
            writer = csv.DictWriter(output, fieldnames=list(row.keys()))
            writer.writeheader()
        writer.writerow(row)
    response = Response(output.getvalue(), mimetype="text/csv")
    response.headers["Content-Disposition"] = "attachment; filename=ews_live_events.csv"
    return response

@app.route("/api/trigger_retrain", methods=["POST"])
def trigger_retrain():
    return jsonify(execute_weekly_retrain())


@app.route("/api/predict/nlp", methods=["POST"])
def api_predict_nlp():
    data = request.get_json(silent=True) or {}
    text = data.get("text") or request.form.get("text", "")
    if not text:
        return jsonify({"error": "text is required"}), 400
    return jsonify(model_hub.predict_nlp(text))


@app.route("/api/predict/classification", methods=["POST"])
def api_predict_classification():
    data = request.get_json(silent=True) or {}
    text = data.get("text") or data.get("features") or request.form.get("text", "")
    if not text:
        return jsonify({"error": "text or JSON features required"}), 400
    try:
        return jsonify(model_hub.predict_classification(str(text)))
    except Exception as e:
        return jsonify({"error": str(e)}), 400


@app.route("/api/predict/image", methods=["POST"])
def api_predict_image():
    if "image" not in request.files:
        return jsonify({"error": "image file required"}), 400
    path = model_hub.save_upload(request.files["image"], "cnn")
    return jsonify(model_hub.predict_image(path))


@app.route("/api/predict/cluster", methods=["POST"])
def api_predict_cluster():
    data = request.get_json(silent=True) or {}
    try:
        lat = float(data.get("lat", request.form.get("lat", 28.0)))
        lon = float(data.get("lon", request.form.get("lon", 85.0)))
        mag = data.get("magnitude", request.form.get("magnitude"))
        magnitude = float(mag) if mag not in (None, "") else None
    except ValueError:
        return jsonify({"error": "lat/lon must be numeric"}), 400
    return jsonify(model_hub.predict_cluster(lat, lon, magnitude))


@app.route("/api/predict/gan", methods=["POST"])
def api_predict_gan():
    image_path = None
    if "image" in request.files and request.files["image"].filename:
        image_path = model_hub.save_upload(request.files["image"], "gan")
    return jsonify(model_hub.predict_gan(image_path))


@app.route("/api/predict/fusion", methods=["POST"])
def api_predict_fusion():
    data = request.get_json(silent=True) or {}
    text = data.get("text", "")
    lat = float(data.get("lat", 28.0))
    lon = float(data.get("lon", 85.0))
    magnitude = float(data.get("magnitude", 5.0))
    image_path = ""
    if "image" in request.files and request.files["image"].filename:
        image_path = model_hub.save_upload(request.files["image"], "fusion")
    return jsonify(model_hub.predict_fusion(text, image_path, lat, lon, magnitude))


@app.route("/api/agent", methods=["POST"])
def api_agent():
    data = request.get_json(silent=True) or {}
    message = data.get("message") or request.form.get("message", "")
    if not message:
        return jsonify({"error": "message is required"}), 400

    image_path = None
    if "image" in request.files and request.files["image"].filename:
        image_path = model_hub.save_upload(request.files["image"], "agent")

    lat = data.get("lat")
    lon = data.get("lon")
    magnitude = data.get("magnitude")
    feature_text = data.get("feature_text")

    result = agent.run(
        message,
        lat=float(lat) if lat not in (None, "") else None,
        lon=float(lon) if lon not in (None, "") else None,
        magnitude=float(magnitude) if magnitude not in (None, "") else None,
        image_path=image_path,
        feature_text=feature_text,
    )
    return jsonify(result)


@app.route("/predict/text", methods=["POST"])
def predict_text():
    data = request.json or {}
    return jsonify(model_hub.predict_nlp(data.get("text", "")))


if __name__ == "__main__":
    app.run(debug=True, port=5000, use_reloader=False)
