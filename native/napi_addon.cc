#include <napi.h>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <string>
#include <vector>

#include "mm_bridge.h"

namespace {

struct OwnedOptions {
	mmb_options_t o;
	std::string preset;
	std::string junc_bed;
	std::string jump_bed;
	std::string pass1_bed;
	std::string spsc_file;
	std::string alt_file;
	std::string split_prefix;
	std::string rg_line;

	OwnedOptions() { mmb_options_init(&o); }

	void bindStrings() {
		o.preset = preset.empty() ? nullptr : preset.c_str();
		o.junc_bed = junc_bed.empty() ? nullptr : junc_bed.c_str();
		o.jump_bed = jump_bed.empty() ? nullptr : jump_bed.c_str();
		o.pass1_bed = pass1_bed.empty() ? nullptr : pass1_bed.c_str();
		o.spsc_file = spsc_file.empty() ? nullptr : spsc_file.c_str();
		o.alt_file = alt_file.empty() ? nullptr : alt_file.c_str();
		o.split_prefix = split_prefix.empty() ? nullptr : split_prefix.c_str();
		o.rg_line = rg_line.empty() ? nullptr : rg_line.c_str();
	}
};

static int getIntProp(const Napi::Object &obj, const char *key, int fallback) {
	if (!obj.Has(key)) return fallback;
	Napi::Value v = obj.Get(key);
	if (v.IsNumber()) return v.As<Napi::Number>().Int32Value();
	return fallback;
}

static int64_t getInt64Prop(const Napi::Object &obj, const char *key, int64_t fallback) {
	if (!obj.Has(key)) return fallback;
	Napi::Value v = obj.Get(key);
	if (v.IsNumber()) return v.As<Napi::Number>().Int64Value();
	return fallback;
}

static uint32_t getUint32Prop(const Napi::Object &obj, const char *key, uint32_t fallback) {
	if (!obj.Has(key)) return fallback;
	Napi::Value v = obj.Get(key);
	if (v.IsNumber()) return v.As<Napi::Number>().Uint32Value();
	return fallback;
}

static float getFloatProp(const Napi::Object &obj, const char *key, float fallback) {
	if (!obj.Has(key)) return fallback;
	Napi::Value v = obj.Get(key);
	if (v.IsNumber()) return v.As<Napi::Number>().FloatValue();
	return fallback;
}

static std::string getStrProp(const Napi::Object &obj, const char *key) {
	if (!obj.Has(key)) return "";
	Napi::Value v = obj.Get(key);
	if (v.IsString()) return v.As<Napi::String>().Utf8Value();
	return "";
}

static std::unique_ptr<OwnedOptions> parseOptions(const Napi::Value &val) {
	auto owned = std::make_unique<OwnedOptions>();
	if (!val.IsObject()) {
		owned->bindStrings();
		return owned;
	}
	Napi::Object obj = val.As<Napi::Object>();
	owned->preset = getStrProp(obj, "preset");
	owned->o.k = getIntProp(obj, "k", -1);
	owned->o.w = getIntProp(obj, "w", -1);
	owned->o.hpc = getIntProp(obj, "hpc", -1);
	owned->o.idx_no_seq = getIntProp(obj, "idxNoSeq", -1);
	owned->o.bucket_bits = getIntProp(obj, "bucketBits", -1);
	owned->o.mini_batch_size = getInt64Prop(obj, "miniBatchSize", -1);
	owned->o.batch_size = getInt64Prop(obj, "batchSize", -1);

	owned->o.max_intron_len = getIntProp(obj, "maxIntronLen", -1);
	owned->o.bw = getIntProp(obj, "bw", -1);
	owned->o.bw_long = getIntProp(obj, "bwLong", -1);
	owned->o.max_gap = getIntProp(obj, "maxGap", -1);
	owned->o.max_frag_len = getIntProp(obj, "maxFragLen", -1);
	owned->o.min_cnt = getIntProp(obj, "minCnt", -1);
	owned->o.min_chain_score = getIntProp(obj, "minChainScore", -1);
	owned->o.max_chain_skip = getIntProp(obj, "maxChainSkip", -1);
	owned->o.max_chain_iter = getIntProp(obj, "maxChainIter", -1);
	owned->o.best_n = getIntProp(obj, "bestN", -1);
	owned->o.pri_ratio = getFloatProp(obj, "priRatio", -1.0f);
	owned->o.mask_level = getFloatProp(obj, "maskLevel", -1.0f);
	owned->o.mask_len = getIntProp(obj, "maskLen", -1);

	owned->o.a = getIntProp(obj, "a", -1);
	owned->o.b = getIntProp(obj, "b", -1);
	owned->o.q = getIntProp(obj, "q", -1);
	owned->o.e = getIntProp(obj, "e", -1);
	owned->o.q2 = getIntProp(obj, "q2", -1);
	owned->o.e2 = getIntProp(obj, "e2", -1);
	owned->o.sc_ambi = getIntProp(obj, "scAmbi", -1);
	owned->o.transition = getIntProp(obj, "transition", -1);
	owned->o.zdrop = getIntProp(obj, "zdrop", -1);
	owned->o.zdrop_inv = getIntProp(obj, "zdropInv", -1);
	owned->o.end_bonus = getIntProp(obj, "endBonus", -1);
	owned->o.min_dp_max = getIntProp(obj, "minDpMax", -1);
	owned->o.noncan = getIntProp(obj, "noncan", -1);
	owned->o.junc_bonus = getIntProp(obj, "juncBonus", -1);
	owned->o.junc_pen = getIntProp(obj, "juncPen", -1);
	owned->o.splice_strand = getIntProp(obj, "spliceStrand", -1);
	owned->o.splice_flank = getIntProp(obj, "spliceFlank", -1);

	owned->o.mid_occ_frac = getFloatProp(obj, "midOccFrac", -1.0f);
	owned->o.mid_occ = getIntProp(obj, "midOcc", -1);
	owned->o.min_mid_occ = getIntProp(obj, "minMidOcc", -1);
	owned->o.max_mid_occ = getIntProp(obj, "maxMidOcc", -1);
	owned->o.occ_dist = getIntProp(obj, "occDist", -1);
	owned->o.alt_drop = getFloatProp(obj, "altDrop", -1.0f);
	owned->o.spsc_scale = getFloatProp(obj, "spscScale", -1.0f);

	owned->o.n_threads = getIntProp(obj, "nThreads", 1);
	owned->o.verbose = getIntProp(obj, "verbose", 0);
	owned->o.set_flags_lo = getUint32Prop(obj, "setFlagsLo", 0);
	owned->o.set_flags_hi = getUint32Prop(obj, "setFlagsHi", 0);
	owned->o.clear_flags_lo = getUint32Prop(obj, "clearFlagsLo", 0);
	owned->o.clear_flags_hi = getUint32Prop(obj, "clearFlagsHi", 0);

	owned->junc_bed = getStrProp(obj, "juncBed");
	owned->jump_bed = getStrProp(obj, "jumpBed");
	owned->pass1_bed = getStrProp(obj, "pass1Bed");
	owned->spsc_file = getStrProp(obj, "spscFile");
	owned->alt_file = getStrProp(obj, "altFile");
	owned->split_prefix = getStrProp(obj, "splitPrefix");
	owned->rg_line = getStrProp(obj, "rgLine");
	owned->bindStrings();
	return owned;
}

static Napi::Array hitListToJsArray(Napi::Env env, const mmb_hit_list_t &list) {
	Napi::Array arr = Napi::Array::New(env, static_cast<size_t>(list.n_hits));
	for (int i = 0; i < list.n_hits; ++i) {
		const mmb_hit_t &h = list.hits[i];
		Napi::Object obj = Napi::Object::New(env);
		obj.Set("contig", Napi::String::New(env, h.contig ? h.contig : ""));
		obj.Set("contigLength", Napi::Number::New(env, h.contig_len));
		obj.Set("refStart", Napi::Number::New(env, h.ref_start));
		obj.Set("refEnd", Napi::Number::New(env, h.ref_end));
		obj.Set("queryStart", Napi::Number::New(env, h.query_start));
		obj.Set("queryEnd", Napi::Number::New(env, h.query_end));
		obj.Set("strand", Napi::Number::New(env, h.strand));
		obj.Set("transStrand", Napi::Number::New(env, h.trans_strand));
		obj.Set("mapq", Napi::Number::New(env, h.mapq));
		obj.Set("score", Napi::Number::New(env, h.score));
		obj.Set("mlen", Napi::Number::New(env, h.mlen));
		obj.Set("blen", Napi::Number::New(env, h.blen));
		obj.Set("nm", Napi::Number::New(env, h.nm));
		obj.Set("isPrimary", Napi::Boolean::New(env, h.is_primary != 0));
		obj.Set("readNum", Napi::Number::New(env, h.read_num));

		if (h.n_cigar > 0 && h.cigar) {
			Napi::Uint32Array cig = Napi::Uint32Array::New(env, h.n_cigar);
			std::memcpy(cig.Data(), h.cigar, h.n_cigar * sizeof(uint32_t));
			obj.Set("cigarRaw", cig);
		} else {
			obj.Set("cigarRaw", Napi::Uint32Array::New(env, 0));
		}

		obj.Set("cs", Napi::String::New(env, h.cs ? h.cs : ""));
		obj.Set("ds", Napi::String::New(env, h.ds ? h.ds : ""));
		obj.Set("md", Napi::String::New(env, h.md ? h.md : ""));
		if (h.paf_line) obj.Set("pafLine", Napi::String::New(env, h.paf_line));
		if (h.sam_line) obj.Set("samLine", Napi::String::New(env, h.sam_line));
		arr.Set(static_cast<uint32_t>(i), obj);
	}
	return arr;
}

class NativeAlignerWrap : public Napi::ObjectWrap<NativeAlignerWrap> {
public:
	static Napi::FunctionReference constructor;

	static Napi::Object Init(Napi::Env env, Napi::Object exports) {
		Napi::Function func = DefineClass(env, "NativeAligner", {
			InstanceMethod("map", &NativeAlignerWrap::MapAsync),
			InstanceMethod("mapSync", &NativeAlignerWrap::MapSync),
			InstanceMethod("mapFiles", &NativeAlignerWrap::MapFilesAsync),
			InstanceMethod("saveIndex", &NativeAlignerWrap::SaveIndexAsync),
			InstanceMethod("getSequence", &NativeAlignerWrap::GetSequence),
			InstanceMethod("getContigs", &NativeAlignerWrap::GetContigs),
			InstanceMethod("getMeta", &NativeAlignerWrap::GetMeta),
			InstanceMethod("close", &NativeAlignerWrap::Close),
		});
		constructor = Napi::Persistent(func);
		constructor.SuppressDestruct();
		exports.Set("NativeAligner", func);
		return exports;
	}

	NativeAlignerWrap(const Napi::CallbackInfo &info)
		: Napi::ObjectWrap<NativeAlignerWrap>(info), aligner_(nullptr) {
		if (info.Length() > 0 && info[0].IsExternal()) {
			aligner_ = info[0].As<Napi::External<mmb_aligner_t>>().Data();
		}
	}

	~NativeAlignerWrap() override {
		if (aligner_) {
			mmb_aligner_destroy(aligner_);
			aligner_ = nullptr;
		}
	}

	mmb_aligner_t *ptr() const { return aligner_; }

private:
	mmb_aligner_t *aligner_;

	void ensureOpen(Napi::Env env) const {
		if (!aligner_) {
			Napi::Error::New(env, "Aligner has been closed").ThrowAsJavaScriptException();
		}
	}

	Napi::Value Close(const Napi::CallbackInfo &info) {
		if (aligner_) {
			mmb_aligner_destroy(aligner_);
			aligner_ = nullptr;
		}
		return info.Env().Undefined();
	}

	Napi::Value GetMeta(const Napi::CallbackInfo &info) {
		Napi::Env env = info.Env();
		ensureOpen(env);
		if (env.IsExceptionPending()) return env.Undefined();
		mmb_meta_t m{};
		mmb_aligner_get_meta(aligner_, &m);
		Napi::Object obj = Napi::Object::New(env);
		obj.Set("k", Napi::Number::New(env, m.k));
		obj.Set("w", Napi::Number::New(env, m.w));
		obj.Set("isHpc", Napi::Boolean::New(env, m.is_hpc != 0));
		obj.Set("hasSeq", Napi::Boolean::New(env, m.has_seq != 0));
		obj.Set("isMultipart", Napi::Boolean::New(env, m.is_multipart != 0));
		obj.Set("contigCount", Napi::Number::New(env, m.n_seq));
		return obj;
	}

	Napi::Value GetContigs(const Napi::CallbackInfo &info) {
		Napi::Env env = info.Env();
		ensureOpen(env);
		if (env.IsExceptionPending()) return env.Undefined();
		mmb_contig_t *contigs = nullptr;
		uint32_t n = mmb_aligner_get_contigs(aligner_, &contigs);
		Napi::Array arr = Napi::Array::New(env, n);
		for (uint32_t i = 0; i < n; ++i) {
			Napi::Object c = Napi::Object::New(env);
			c.Set("name", Napi::String::New(env, contigs[i].name ? contigs[i].name : ""));
			c.Set("length", Napi::Number::New(env, contigs[i].length));
			c.Set("isAlt", Napi::Boolean::New(env, contigs[i].is_alt != 0));
			arr.Set(i, c);
		}
		free(contigs);
		return arr;
	}

	Napi::Value GetSequence(const Napi::CallbackInfo &info) {
		Napi::Env env = info.Env();
		ensureOpen(env);
		if (env.IsExceptionPending()) return env.Undefined();
		if (info.Length() < 1 || !info[0].IsString()) {
			Napi::TypeError::New(env, "contig name is required").ThrowAsJavaScriptException();
			return env.Null();
		}
		std::string name = info[0].As<Napi::String>().Utf8Value();
		int start = (info.Length() > 1 && info[1].IsNumber()) ? info[1].As<Napi::Number>().Int32Value() : 0;
		int end = (info.Length() > 2 && info[2].IsNumber()) ? info[2].As<Napi::Number>().Int32Value() : 0x7fffffff;
		int out_len = 0;
		char *s = mmb_aligner_get_seq(aligner_, name.c_str(), start, end, &out_len);
		if (!s) return env.Null();
		Napi::String res = Napi::String::New(env, s, static_cast<size_t>(out_len));
		free(s);
		return res;
	}

	Napi::Value MapSync(const Napi::CallbackInfo &info);
	Napi::Value MapAsync(const Napi::CallbackInfo &info);
	Napi::Value SaveIndexAsync(const Napi::CallbackInfo &info);
	Napi::Value MapFilesAsync(const Napi::CallbackInfo &info);
};

Napi::FunctionReference NativeAlignerWrap::constructor;

struct MapParams {
	std::string qname;
	std::string seq1;
	std::string qual1;
	std::string seq2;
	std::string qual2;
	int req_cs = -1;
	int req_ds = -1;
	int req_md = -1;
	int req_paf = 0;
	int req_sam = 0;
	uint32_t extra_lo = 0;
	uint32_t extra_hi = 0;
	int max_frag_len = 0;
};

static MapParams parseMapParams(const Napi::CallbackInfo &info) {
	MapParams p;
	p.qname = (info.Length() > 0 && info[0].IsString()) ? info[0].As<Napi::String>().Utf8Value() : "query";
	p.seq1 = (info.Length() > 1 && info[1].IsString()) ? info[1].As<Napi::String>().Utf8Value() : "";
	p.qual1 = (info.Length() > 2 && info[2].IsString()) ? info[2].As<Napi::String>().Utf8Value() : "";
	p.seq2 = (info.Length() > 3 && info[3].IsString()) ? info[3].As<Napi::String>().Utf8Value() : "";
	p.qual2 = (info.Length() > 4 && info[4].IsString()) ? info[4].As<Napi::String>().Utf8Value() : "";
	if (info.Length() > 5 && info[5].IsObject()) {
		Napi::Object o = info[5].As<Napi::Object>();
		p.req_cs = getIntProp(o, "csMode", -1);
		p.req_ds = getIntProp(o, "dsMode", -1);
		p.req_md = getIntProp(o, "mdMode", -1);
		p.req_paf = getIntProp(o, "pafLine", 0);
		p.req_sam = getIntProp(o, "samLine", 0);
		p.extra_lo = getUint32Prop(o, "extraFlagsLo", 0);
		p.extra_hi = getUint32Prop(o, "extraFlagsHi", 0);
		p.max_frag_len = getIntProp(o, "maxFragLen", 0);
	}
	return p;
}

Napi::Value NativeAlignerWrap::MapSync(const Napi::CallbackInfo &info) {
	Napi::Env env = info.Env();
	ensureOpen(env);
	if (env.IsExceptionPending()) return env.Undefined();
	MapParams p = parseMapParams(info);
	mmb_hit_list_t hits{};
	char err[512] = {0};
	int rc = mmb_aligner_map(
		aligner_, p.qname.c_str(),
		p.seq1.c_str(), static_cast<int>(p.seq1.size()), p.qual1.empty() ? nullptr : p.qual1.c_str(),
		p.seq2.empty() ? nullptr : p.seq2.c_str(), static_cast<int>(p.seq2.size()), p.qual2.empty() ? nullptr : p.qual2.c_str(),
		p.req_cs, p.req_ds, p.req_md, p.req_paf, p.req_sam,
		p.extra_lo, p.extra_hi, p.max_frag_len, &hits, err, sizeof(err));
	if (rc < 0) {
		Napi::Error::New(env, err[0] ? err : "Alignment failed").ThrowAsJavaScriptException();
		return env.Undefined();
	}
	Napi::Array out = hitListToJsArray(env, hits);
	mmb_hit_list_free(&hits);
	return out;
}

class MapWorker : public Napi::AsyncWorker {
public:
	MapWorker(Napi::Env env, Napi::Object alignerObj, mmb_aligner_t *aligner, MapParams params)
		: Napi::AsyncWorker(env),
		  deferred_(Napi::Promise::Deferred::New(env)),
		  alignerRef_(Napi::Persistent(alignerObj)),
		  aligner_(aligner),
		  p_(std::move(params)) {}

	~MapWorker() override {
		mmb_hit_list_free(&hits_);
	}

	Napi::Promise Promise() { return deferred_.Promise(); }

	void Execute() override {
		char err[512] = {0};
		int rc = mmb_aligner_map(
			aligner_, p_.qname.c_str(),
			p_.seq1.c_str(), static_cast<int>(p_.seq1.size()), p_.qual1.empty() ? nullptr : p_.qual1.c_str(),
			p_.seq2.empty() ? nullptr : p_.seq2.c_str(), static_cast<int>(p_.seq2.size()), p_.qual2.empty() ? nullptr : p_.qual2.c_str(),
			p_.req_cs, p_.req_ds, p_.req_md, p_.req_paf, p_.req_sam,
			p_.extra_lo, p_.extra_hi, p_.max_frag_len, &hits_, err, sizeof(err));
		if (rc < 0) SetError(err[0] ? err : "Alignment failed");
	}

	void OnOK() override {
		Napi::Env env = Env();
		Napi::Array arr = hitListToJsArray(env, hits_);
		mmb_hit_list_free(&hits_);
		deferred_.Resolve(arr);
	}

	void OnError(const Napi::Error &e) override {
		deferred_.Reject(e.Value());
	}

private:
	Napi::Promise::Deferred deferred_;
	Napi::ObjectReference alignerRef_;
	mmb_aligner_t *aligner_;
	MapParams p_;
	mmb_hit_list_t hits_{};
};

Napi::Value NativeAlignerWrap::MapAsync(const Napi::CallbackInfo &info) {
	Napi::Env env = info.Env();
	ensureOpen(env);
	if (env.IsExceptionPending()) return env.Undefined();
	MapParams p = parseMapParams(info);
	auto *worker = new MapWorker(env, info.This().As<Napi::Object>(), aligner_, std::move(p));
	Napi::Promise prom = worker->Promise();
	worker->Queue();
	return prom;
}

class SaveIndexWorker : public Napi::AsyncWorker {
public:
	SaveIndexWorker(Napi::Env env, Napi::Object alignerObj, mmb_aligner_t *aligner, std::string outPath)
		: Napi::AsyncWorker(env),
		  deferred_(Napi::Promise::Deferred::New(env)),
		  alignerRef_(Napi::Persistent(alignerObj)),
		  aligner_(aligner),
		  outPath_(std::move(outPath)) {}

	Napi::Promise Promise() { return deferred_.Promise(); }

	void Execute() override {
		char err[512] = {0};
		if (mmb_aligner_save_index(aligner_, outPath_.c_str(), err, sizeof(err)) < 0) {
			SetError(err[0] ? err : "Failed to save index");
		}
	}

	void OnOK() override { deferred_.Resolve(Env().Undefined()); }
	void OnError(const Napi::Error &e) override { deferred_.Reject(e.Value()); }

private:
	Napi::Promise::Deferred deferred_;
	Napi::ObjectReference alignerRef_;
	mmb_aligner_t *aligner_;
	std::string outPath_;
};

Napi::Value NativeAlignerWrap::SaveIndexAsync(const Napi::CallbackInfo &info) {
	Napi::Env env = info.Env();
	ensureOpen(env);
	if (env.IsExceptionPending()) return env.Undefined();
	if (info.Length() < 1 || !info[0].IsString()) {
		Napi::TypeError::New(env, "output path is required").ThrowAsJavaScriptException();
		return env.Undefined();
	}
	auto *worker = new SaveIndexWorker(env, info.This().As<Napi::Object>(), aligner_, info[0].As<Napi::String>().Utf8Value());
	Napi::Promise prom = worker->Promise();
	worker->Queue();
	return prom;
}

class CreateFromSeqsWorker : public Napi::AsyncWorker {
public:
	CreateFromSeqsWorker(Napi::Env env, std::vector<std::string> seqs, std::vector<std::string> names, std::unique_ptr<OwnedOptions> opts)
		: Napi::AsyncWorker(env),
		  deferred_(Napi::Promise::Deferred::New(env)),
		  seqs_(std::move(seqs)),
		  names_(std::move(names)),
		  opts_(std::move(opts)) {}

	Napi::Promise Promise() { return deferred_.Promise(); }

	void Execute() override {
		std::vector<const char *> seq_ptrs(seqs_.size());
		std::vector<const char *> name_ptrs(names_.size());
		for (size_t i = 0; i < seqs_.size(); ++i) {
			seq_ptrs[i] = seqs_[i].c_str();
			name_ptrs[i] = names_[i].c_str();
		}
		char err[512] = {0};
		aligner_ = mmb_aligner_create_from_seqs(
			seq_ptrs.data(), name_ptrs.data(), static_cast<int>(seqs_.size()),
			&opts_->o, err, sizeof(err));
		if (!aligner_) SetError(err[0] ? err : "Failed to build in-memory index");
	}

	void OnOK() override {
		Napi::Env env = Env();
		Napi::Object instance = NativeAlignerWrap::constructor.New({
			Napi::External<mmb_aligner_t>::New(env, aligner_)
		});
		aligner_ = nullptr;
		deferred_.Resolve(instance);
	}

	void OnError(const Napi::Error &e) override {
		if (aligner_) {
			mmb_aligner_destroy(aligner_);
			aligner_ = nullptr;
		}
		deferred_.Reject(e.Value());
	}

private:
	Napi::Promise::Deferred deferred_;
	std::vector<std::string> seqs_;
	std::vector<std::string> names_;
	std::unique_ptr<OwnedOptions> opts_;
	mmb_aligner_t *aligner_ = nullptr;
};

class CreateFromFileWorker : public Napi::AsyncWorker {
public:
	CreateFromFileWorker(Napi::Env env, std::string refPath, std::string idxOutPath, std::unique_ptr<OwnedOptions> opts)
		: Napi::AsyncWorker(env),
		  deferred_(Napi::Promise::Deferred::New(env)),
		  refPath_(std::move(refPath)),
		  idxOutPath_(std::move(idxOutPath)),
		  opts_(std::move(opts)) {}

	Napi::Promise Promise() { return deferred_.Promise(); }

	void Execute() override {
		char err[512] = {0};
		aligner_ = mmb_aligner_create_from_file(
			refPath_.c_str(),
			idxOutPath_.empty() ? nullptr : idxOutPath_.c_str(),
			&opts_->o, err, sizeof(err));
		if (!aligner_) SetError(err[0] ? err : "Failed to load reference file");
	}

	void OnOK() override {
		Napi::Env env = Env();
		Napi::Object instance = NativeAlignerWrap::constructor.New({
			Napi::External<mmb_aligner_t>::New(env, aligner_)
		});
		aligner_ = nullptr;
		deferred_.Resolve(instance);
	}

	void OnError(const Napi::Error &e) override {
		if (aligner_) {
			mmb_aligner_destroy(aligner_);
			aligner_ = nullptr;
		}
		deferred_.Reject(e.Value());
	}

private:
	Napi::Promise::Deferred deferred_;
	std::string refPath_;
	std::string idxOutPath_;
	std::unique_ptr<OwnedOptions> opts_;
	mmb_aligner_t *aligner_ = nullptr;
};

class MapFilesWorker : public Napi::AsyncWorker {
public:
	MapFilesWorker(
		Napi::Env env,
		Napi::Object alignerObj,
		mmb_aligner_t *aligner,
		std::string refPath,
		std::vector<std::string> queryPaths,
		mmb_format_t format,
		std::string outputPath,
		std::unique_ptr<OwnedOptions> opts,
		Napi::Function *onBatchCb)
		: Napi::AsyncWorker(env),
		  deferred_(Napi::Promise::Deferred::New(env)),
		  aligner_(aligner),
		  refPath_(std::move(refPath)),
		  queryPaths_(std::move(queryPaths)),
		  format_(format),
		  outputPath_(std::move(outputPath)),
		  opts_(std::move(opts)) {
		if (!alignerObj.IsEmpty()) alignerRef_ = Napi::Persistent(alignerObj);
		if (onBatchCb) {
			hasTsfn_ = true;
			tsfn_ = Napi::ThreadSafeFunction::New(env, *onBatchCb, "mm2_line_cb", 0, 1);
		}
	}

	~MapFilesWorker() override {
		if (hasTsfn_) tsfn_.Release();
	}

	Napi::Promise Promise() { return deferred_.Promise(); }

	static int lineBridgeCb(const char *line, size_t len, void *ud) {
		auto *self = static_cast<MapFilesWorker *>(ud);
		self->batch_.emplace_back(line, len);
		if (self->batch_.size() >= 256) {
			self->flushBatch();
		}
		return 0;
	}

	void flushBatch() {
		if (!hasTsfn_ || batch_.empty()) return;
		auto *vec = new std::vector<std::string>(std::move(batch_));
		batch_.clear();
		tsfn_.BlockingCall(vec, [](Napi::Env env, Napi::Function jsCb, std::vector<std::string> *lines) {
			Napi::Array arr = Napi::Array::New(env, lines->size());
			for (size_t i = 0; i < lines->size(); ++i) {
				arr.Set(static_cast<uint32_t>(i), Napi::String::New(env, (*lines)[i]));
			}
			delete lines;
			jsCb.Call({arr});
		});
	}

	void Execute() override {
		std::vector<const char *> qptrs(queryPaths_.size());
		for (size_t i = 0; i < queryPaths_.size(); ++i) qptrs[i] = queryPaths_[i].c_str();
		char err[512] = {0};
		int rc = mmb_map_files(
			aligner_,
			refPath_.empty() ? nullptr : refPath_.c_str(),
			static_cast<int>(qptrs.size()),
			qptrs.data(),
			opts_ ? &opts_->o : nullptr,
			format_,
			outputPath_.empty() ? nullptr : outputPath_.c_str(),
			hasTsfn_ ? lineBridgeCb : nullptr,
			this,
			err,
			sizeof(err));
		flushBatch();
		if (rc < 0) SetError(err[0] ? err : "File mapping failed");
	}

	void OnOK() override {
		deferred_.Resolve(Env().Undefined());
	}

	void OnError(const Napi::Error &e) override {
		deferred_.Reject(e.Value());
	}

private:
	Napi::Promise::Deferred deferred_;
	Napi::ObjectReference alignerRef_;
	mmb_aligner_t *aligner_;
	std::string refPath_;
	std::vector<std::string> queryPaths_;
	mmb_format_t format_;
	std::string outputPath_;
	std::unique_ptr<OwnedOptions> opts_;
	bool hasTsfn_ = false;
	Napi::ThreadSafeFunction tsfn_;
	std::vector<std::string> batch_;
};

static mmb_format_t parseFormat(const Napi::Value &v) {
	if (!v.IsString()) return MMB_FMT_PAF;
	std::string s = v.As<Napi::String>().Utf8Value();
	if (s == "sam") return MMB_FMT_SAM;
	if (s == "junc") return MMB_FMT_JUNC;
	return MMB_FMT_PAF;
}

static std::vector<std::string> parseStringArray(const Napi::Value &v) {
	std::vector<std::string> out;
	if (v.IsString()) {
		out.push_back(v.As<Napi::String>().Utf8Value());
	} else if (v.IsArray()) {
		Napi::Array arr = v.As<Napi::Array>();
		for (uint32_t i = 0; i < arr.Length(); ++i) {
			out.push_back(arr.Get(i).As<Napi::String>().Utf8Value());
		}
	}
	return out;
}

Napi::Value NativeAlignerWrap::MapFilesAsync(const Napi::CallbackInfo &info) {
	Napi::Env env = info.Env();
	ensureOpen(env);
	if (env.IsExceptionPending()) return env.Undefined();

	auto queryPaths = parseStringArray(info[0]);
	mmb_format_t fmt = parseFormat(info.Length() > 1 ? info[1] : env.Undefined());
	std::string outPath = (info.Length() > 2 && info[2].IsString()) ? info[2].As<Napi::String>().Utf8Value() : "";
	std::unique_ptr<OwnedOptions> opts = (info.Length() > 3 && info[3].IsObject()) ? parseOptions(info[3]) : nullptr;
	Napi::Function cb;
	Napi::Function *cbPtr = nullptr;
	if (info.Length() > 4 && info[4].IsFunction()) {
		cb = info[4].As<Napi::Function>();
		cbPtr = &cb;
	}

	auto *worker = new MapFilesWorker(
		env, info.This().As<Napi::Object>(), aligner_, "",
		std::move(queryPaths), fmt, std::move(outPath), std::move(opts), cbPtr);
	Napi::Promise prom = worker->Promise();
	worker->Queue();
	return prom;
}

class BuildIndexWorker : public Napi::AsyncWorker {
public:
	BuildIndexWorker(Napi::Env env, std::string refPath, std::string outPath, std::unique_ptr<OwnedOptions> opts)
		: Napi::AsyncWorker(env),
		  deferred_(Napi::Promise::Deferred::New(env)),
		  refPath_(std::move(refPath)),
		  outPath_(std::move(outPath)),
		  opts_(std::move(opts)) {}

	Napi::Promise Promise() { return deferred_.Promise(); }

	void Execute() override {
		char err[512] = {0};
		if (mmb_build_index(refPath_.c_str(), outPath_.c_str(), &opts_->o, err, sizeof(err)) < 0) {
			SetError(err[0] ? err : "Failed to build index");
		}
	}

	void OnOK() override { deferred_.Resolve(Env().Undefined()); }
	void OnError(const Napi::Error &e) override { deferred_.Reject(e.Value()); }

private:
	Napi::Promise::Deferred deferred_;
	std::string refPath_;
	std::string outPath_;
	std::unique_ptr<OwnedOptions> opts_;
};

Napi::Value CreateFromSeqs(const Napi::CallbackInfo &info) {
	Napi::Env env = info.Env();
	if (info.Length() < 1 || !info[0].IsArray()) {
		Napi::TypeError::New(env, "records array is required").ThrowAsJavaScriptException();
		return env.Undefined();
	}
	Napi::Array arr = info[0].As<Napi::Array>();
	std::vector<std::string> seqs;
	std::vector<std::string> names;
	seqs.reserve(arr.Length());
	names.reserve(arr.Length());
	for (uint32_t i = 0; i < arr.Length(); ++i) {
		Napi::Object rec = arr.Get(i).As<Napi::Object>();
		names.push_back(getStrProp(rec, "name"));
		seqs.push_back(getStrProp(rec, "seq"));
	}
	auto opts = parseOptions(info.Length() > 1 ? info[1] : env.Undefined());
	auto *worker = new CreateFromSeqsWorker(env, std::move(seqs), std::move(names), std::move(opts));
	Napi::Promise prom = worker->Promise();
	worker->Queue();
	return prom;
}

Napi::Value CreateFromFile(const Napi::CallbackInfo &info) {
	Napi::Env env = info.Env();
	if (info.Length() < 1 || !info[0].IsString()) {
		Napi::TypeError::New(env, "reference file path is required").ThrowAsJavaScriptException();
		return env.Undefined();
	}
	std::string refPath = info[0].As<Napi::String>().Utf8Value();
	std::string idxOut = (info.Length() > 1 && info[1].IsString()) ? info[1].As<Napi::String>().Utf8Value() : "";
	auto opts = parseOptions(info.Length() > 2 ? info[2] : env.Undefined());
	auto *worker = new CreateFromFileWorker(env, std::move(refPath), std::move(idxOut), std::move(opts));
	Napi::Promise prom = worker->Promise();
	worker->Queue();
	return prom;
}

Napi::Value MapFilesStandalone(const Napi::CallbackInfo &info) {
	Napi::Env env = info.Env();
	if (info.Length() < 2 || !info[0].IsString()) {
		Napi::TypeError::New(env, "refPath and queryPaths are required").ThrowAsJavaScriptException();
		return env.Undefined();
	}
	std::string refPath = info[0].As<Napi::String>().Utf8Value();
	auto queryPaths = parseStringArray(info[1]);
	mmb_format_t fmt = parseFormat(info.Length() > 2 ? info[2] : env.Undefined());
	std::string outPath = (info.Length() > 3 && info[3].IsString()) ? info[3].As<Napi::String>().Utf8Value() : "";
	auto opts = parseOptions(info.Length() > 4 ? info[4] : env.Undefined());
	Napi::Function cb;
	Napi::Function *cbPtr = nullptr;
	if (info.Length() > 5 && info[5].IsFunction()) {
		cb = info[5].As<Napi::Function>();
		cbPtr = &cb;
	}
	auto *worker = new MapFilesWorker(
		env, Napi::Object(), nullptr, std::move(refPath),
		std::move(queryPaths), fmt, std::move(outPath), std::move(opts), cbPtr);
	Napi::Promise prom = worker->Promise();
	worker->Queue();
	return prom;
}

Napi::Value BuildIndex(const Napi::CallbackInfo &info) {
	Napi::Env env = info.Env();
	if (info.Length() < 2 || !info[0].IsString() || !info[1].IsString()) {
		Napi::TypeError::New(env, "refPath and outPath are required").ThrowAsJavaScriptException();
		return env.Undefined();
	}
	std::string refPath = info[0].As<Napi::String>().Utf8Value();
	std::string outPath = info[1].As<Napi::String>().Utf8Value();
	auto opts = parseOptions(info.Length() > 2 ? info[2] : env.Undefined());
	auto *worker = new BuildIndexWorker(env, std::move(refPath), std::move(outPath), std::move(opts));
	Napi::Promise prom = worker->Promise();
	worker->Queue();
	return prom;
}

Napi::Value GetInfo(const Napi::CallbackInfo &info) {
	Napi::Env env = info.Env();
	Napi::Object obj = Napi::Object::New(env);
	obj.Set("minimap2Version", Napi::String::New(env, mmb_version()));
#if defined(__aarch64__) || defined(_M_ARM64)
	obj.Set("simd", Napi::String::New(env, "neon"));
	obj.Set("arch", Napi::String::New(env, "arm64"));
#else
	obj.Set("simd", Napi::String::New(env, "sse4.1"));
	obj.Set("arch", Napi::String::New(env, "x64"));
#endif
#if defined(_WIN32)
	obj.Set("platform", Napi::String::New(env, "win32"));
#elif defined(__APPLE__)
	obj.Set("platform", Napi::String::New(env, "darwin"));
#else
	obj.Set("platform", Napi::String::New(env, "linux"));
#endif
	return obj;
}

Napi::Object InitModule(Napi::Env env, Napi::Object exports) {
	NativeAlignerWrap::Init(env, exports);
	exports.Set("createFromSeqs", Napi::Function::New(env, CreateFromSeqs));
	exports.Set("createFromFile", Napi::Function::New(env, CreateFromFile));
	exports.Set("mapFilesStandalone", Napi::Function::New(env, MapFilesStandalone));
	exports.Set("buildIndex", Napi::Function::New(env, BuildIndex));
	exports.Set("getInfo", Napi::Function::New(env, GetInfo));
	return exports;
}

} // namespace

NODE_API_MODULE(minimap2_napi, InitModule)

