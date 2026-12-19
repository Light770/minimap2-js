#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#define MMW_EXPORT EMSCRIPTEN_KEEPALIVE
#else
#define MMW_EXPORT
#endif

#include "mm_bridge.h"

static char g_last_err[1024] = {0};

static void clear_last_err(void) { g_last_err[0] = '\0'; }

/* Minimal JSON string helper (dynamic buffer) */
typedef struct {
	char *s;
	size_t l, m;
} jbuf_t;

static void jbuf_grow(jbuf_t *b, size_t add)
{
	if (b->l + add + 1 > b->m) {
		size_t nm = b->m ? b->m * 2 : 256;
		while (nm < b->l + add + 1) nm *= 2;
		b->s = (char *)realloc(b->s, nm);
		b->m = nm;
	}
}

static void jbuf_puts(jbuf_t *b, const char *s, size_t len)
{
	jbuf_grow(b, len);
	memcpy(b->s + b->l, s, len);
	b->l += len;
	b->s[b->l] = '\0';
}

static void jbuf_cstr(jbuf_t *b, const char *s)
{
	jbuf_puts(b, s, strlen(s));
}

static void jbuf_json_str(jbuf_t *b, const char *s)
{
	const unsigned char *p = (const unsigned char *)(s ? s : "");
	char esc[8];
	jbuf_puts(b, "\"", 1);
	while (*p) {
		unsigned char c = *p++;
		if (c == '"') jbuf_puts(b, "\\\"", 2);
		else if (c == '\\') jbuf_puts(b, "\\\\", 2);
		else if (c == '\b') jbuf_puts(b, "\\b", 2);
		else if (c == '\f') jbuf_puts(b, "\\f", 2);
		else if (c == '\n') jbuf_puts(b, "\\n", 2);
		else if (c == '\r') jbuf_puts(b, "\\r", 2);
		else if (c == '\t') jbuf_puts(b, "\\t", 2);
		else if (c < 0x20) {
			int n = snprintf(esc, sizeof(esc), "\\u%04x", c);
			jbuf_puts(b, esc, (size_t)n);
		} else {
			jbuf_puts(b, (const char *)&c, 1);
		}
	}
	jbuf_puts(b, "\"", 1);
}

static void jbuf_int(jbuf_t *b, int64_t v)
{
	char buf[32];
	int n = snprintf(buf, sizeof(buf), "%lld", (long long)v);
	jbuf_puts(b, buf, (size_t)n);
}

static void jbuf_uint(jbuf_t *b, uint64_t v)
{
	char buf[32];
	int n = snprintf(buf, sizeof(buf), "%llu", (unsigned long long)v);
	jbuf_puts(b, buf, (size_t)n);
}

/* ============================================================================
 * Minimal flat-object JSON parser for options & input records
 * ============================================================================ */

static const char *skip_ws(const char *p)
{
	while (*p && (*p == ' ' || *p == '\t' || *p == '\n' || *p == '\r')) ++p;
	return p;
}

static const char *parse_json_string(const char *p, char **out)
{
	jbuf_t b = {0, 0, 0};
	if (*p != '"') return 0;
	++p;
	while (*p && *p != '"') {
		if (*p == '\\' && p[1]) {
			++p;
			char c = *p++;
			if (c == 'n') jbuf_puts(&b, "\n", 1);
			else if (c == 'r') jbuf_puts(&b, "\r", 1);
			else if (c == 't') jbuf_puts(&b, "\t", 1);
			else if (c == 'b') jbuf_puts(&b, "\b", 1);
			else if (c == 'f') jbuf_puts(&b, "\f", 1);
			else jbuf_puts(&b, &c, 1);
		} else {
			jbuf_puts(&b, p, 1);
			++p;
		}
	}
	if (*p != '"') {
		free(b.s);
		return 0;
	}
	if (!b.s) {
		b.s = (char *)malloc(1);
		b.s[0] = '\0';
	}
	*out = b.s;
	return p + 1;
}

static const char *skip_json_value(const char *p)
{
	p = skip_ws(p);
	if (*p == '"') {
		char *tmp = 0;
		const char *q = parse_json_string(p, &tmp);
		free(tmp);
		return q;
	}
	if (*p == '{' || *p == '[') {
		char open = *p, close = (open == '{') ? '}' : ']';
		int depth = 1;
		++p;
		while (*p && depth > 0) {
			if (*p == '"') {
				char *tmp = 0;
				p = parse_json_string(p, &tmp);
				free(tmp);
				if (!p) return 0;
				continue;
			}
			if (*p == open) ++depth;
			else if (*p == close) --depth;
			++p;
		}
		return p;
	}
	while (*p && *p != ',' && *p != '}' && *p != ']' && *p != ' ' && *p != '\t' && *p != '\n' && *p != '\r')
		++p;
	return p;
}

typedef struct {
	mmb_options_t o;
	char *preset, *junc_bed, *jump_bed, *pass1_bed, *spsc_file, *alt_file, *split_prefix, *rg_line;
} wasm_opts_t;

static void wasm_opts_free(wasm_opts_t *w)
{
	free(w->preset);
	free(w->junc_bed);
	free(w->jump_bed);
	free(w->pass1_bed);
	free(w->spsc_file);
	free(w->alt_file);
	free(w->split_prefix);
	free(w->rg_line);
}

static void parse_options_json(const char *json, wasm_opts_t *w)
{
	const char *p;
	memset(w, 0, sizeof(*w));
	mmb_options_init(&w->o);
	if (!json || !json[0]) return;
	p = skip_ws(json);
	if (*p != '{') return;
	++p;
	while (*p) {
		char *key = 0;
		p = skip_ws(p);
		if (*p == '}') break;
		if (*p == ',') { ++p; continue; }
		if (*p != '"') break;
		p = parse_json_string(p, &key);
		if (!p) break;
		p = skip_ws(p);
		if (*p != ':') { free(key); break; }
		p = skip_ws(p + 1);

		if (*p == '"') {
			char *val = 0;
			p = parse_json_string(p, &val);
			if (!p) { free(key); break; }
			if (strcmp(key, "preset") == 0) { free(w->preset); w->preset = val; w->o.preset = val; }
			else if (strcmp(key, "juncBed") == 0) { free(w->junc_bed); w->junc_bed = val; w->o.junc_bed = val; }
			else if (strcmp(key, "jumpBed") == 0) { free(w->jump_bed); w->jump_bed = val; w->o.jump_bed = val; }
			else if (strcmp(key, "pass1Bed") == 0) { free(w->pass1_bed); w->pass1_bed = val; w->o.pass1_bed = val; }
			else if (strcmp(key, "spscFile") == 0) { free(w->spsc_file); w->spsc_file = val; w->o.spsc_file = val; }
			else if (strcmp(key, "altFile") == 0) { free(w->alt_file); w->alt_file = val; w->o.alt_file = val; }
			else if (strcmp(key, "splitPrefix") == 0) { free(w->split_prefix); w->split_prefix = val; w->o.split_prefix = val; }
			else if (strcmp(key, "rgLine") == 0) { free(w->rg_line); w->rg_line = val; w->o.rg_line = val; }
			else free(val);
		} else if (*p == '-' || (*p >= '0' && *p <= '9')) {
			char *endp = 0;
			double dv = strtod(p, &endp);
			int64_t iv = (int64_t)dv;
			if (strcmp(key, "k") == 0) w->o.k = (int)iv;
			else if (strcmp(key, "w") == 0) w->o.w = (int)iv;
			else if (strcmp(key, "hpc") == 0) w->o.hpc = (int)iv;
			else if (strcmp(key, "idxNoSeq") == 0) w->o.idx_no_seq = (int)iv;
			else if (strcmp(key, "bucketBits") == 0) w->o.bucket_bits = (int)iv;
			else if (strcmp(key, "miniBatchSize") == 0) w->o.mini_batch_size = iv;
			else if (strcmp(key, "batchSize") == 0) w->o.batch_size = iv;
			else if (strcmp(key, "maxIntronLen") == 0) w->o.max_intron_len = (int)iv;
			else if (strcmp(key, "bw") == 0) w->o.bw = (int)iv;
			else if (strcmp(key, "bwLong") == 0) w->o.bw_long = (int)iv;
			else if (strcmp(key, "maxGap") == 0) w->o.max_gap = (int)iv;
			else if (strcmp(key, "maxFragLen") == 0) w->o.max_frag_len = (int)iv;
			else if (strcmp(key, "minCnt") == 0) w->o.min_cnt = (int)iv;
			else if (strcmp(key, "minChainScore") == 0) w->o.min_chain_score = (int)iv;
			else if (strcmp(key, "maxChainSkip") == 0) w->o.max_chain_skip = (int)iv;
			else if (strcmp(key, "maxChainIter") == 0) w->o.max_chain_iter = (int)iv;
			else if (strcmp(key, "bestN") == 0) w->o.best_n = (int)iv;
			else if (strcmp(key, "priRatio") == 0) w->o.pri_ratio = (float)dv;
			else if (strcmp(key, "maskLevel") == 0) w->o.mask_level = (float)dv;
			else if (strcmp(key, "maskLen") == 0) w->o.mask_len = (int)iv;
			else if (strcmp(key, "a") == 0) w->o.a = (int)iv;
			else if (strcmp(key, "b") == 0) w->o.b = (int)iv;
			else if (strcmp(key, "q") == 0) w->o.q = (int)iv;
			else if (strcmp(key, "e") == 0) w->o.e = (int)iv;
			else if (strcmp(key, "q2") == 0) w->o.q2 = (int)iv;
			else if (strcmp(key, "e2") == 0) w->o.e2 = (int)iv;
			else if (strcmp(key, "scAmbi") == 0) w->o.sc_ambi = (int)iv;
			else if (strcmp(key, "transition") == 0) w->o.transition = (int)iv;
			else if (strcmp(key, "zdrop") == 0) w->o.zdrop = (int)iv;
			else if (strcmp(key, "zdropInv") == 0) w->o.zdrop_inv = (int)iv;
			else if (strcmp(key, "endBonus") == 0) w->o.end_bonus = (int)iv;
			else if (strcmp(key, "minDpMax") == 0) w->o.min_dp_max = (int)iv;
			else if (strcmp(key, "noncan") == 0) w->o.noncan = (int)iv;
			else if (strcmp(key, "juncBonus") == 0) w->o.junc_bonus = (int)iv;
			else if (strcmp(key, "juncPen") == 0) w->o.junc_pen = (int)iv;
			else if (strcmp(key, "spliceStrand") == 0) w->o.splice_strand = (int)iv;
			else if (strcmp(key, "spliceFlank") == 0) w->o.splice_flank = (int)iv;
			else if (strcmp(key, "midOccFrac") == 0) w->o.mid_occ_frac = (float)dv;
			else if (strcmp(key, "midOcc") == 0) w->o.mid_occ = (int)iv;
			else if (strcmp(key, "minMidOcc") == 0) w->o.min_mid_occ = (int)iv;
			else if (strcmp(key, "maxMidOcc") == 0) w->o.max_mid_occ = (int)iv;
			else if (strcmp(key, "occDist") == 0) w->o.occ_dist = (int)iv;
			else if (strcmp(key, "altDrop") == 0) w->o.alt_drop = (float)dv;
			else if (strcmp(key, "spscScale") == 0) w->o.spsc_scale = (float)dv;
			else if (strcmp(key, "nThreads") == 0) w->o.n_threads = (int)iv;
			else if (strcmp(key, "verbose") == 0) w->o.verbose = (int)iv;
			else if (strcmp(key, "setFlagsLo") == 0) w->o.set_flags_lo = (uint32_t)strtoul(p, 0, 10);
			else if (strcmp(key, "setFlagsHi") == 0) w->o.set_flags_hi = (uint32_t)strtoul(p, 0, 10);
			else if (strcmp(key, "clearFlagsLo") == 0) w->o.clear_flags_lo = (uint32_t)strtoul(p, 0, 10);
			else if (strcmp(key, "clearFlagsHi") == 0) w->o.clear_flags_hi = (uint32_t)strtoul(p, 0, 10);
			p = endp;
		} else {
			p = skip_json_value(p);
		}
		free(key);
		if (!p) break;
	}
}

MMW_EXPORT const char *mmw_last_error(void)
{
	return g_last_err;
}

MMW_EXPORT const char *mmw_version(void)
{
	return mmb_version();
}

MMW_EXPORT void mmw_free(void *ptr)
{
	free(ptr);
}

MMW_EXPORT mmb_aligner_t *mmw_create_from_seqs_json(const char *records_json, const char *opts_json)
{
	wasm_opts_t w;
	const char *p;
	char **names = 0, **seqs = 0;
	int n = 0, cap = 0, i;
	mmb_aligner_t *a = 0;

	clear_last_err();
	parse_options_json(opts_json, &w);

	p = skip_ws(records_json ? records_json : "");
	if (*p != '[') {
		snprintf(g_last_err, sizeof(g_last_err), "Expected JSON array of {name, seq}");
		wasm_opts_free(&w);
		return 0;
	}
	++p;
	while (*p) {
		char *nm = 0, *sq = 0;
		p = skip_ws(p);
		if (*p == ']') break;
		if (*p == ',') { ++p; continue; }
		if (*p != '{') break;
		++p;
		while (*p) {
			char *k = 0;
			p = skip_ws(p);
			if (*p == '}') { ++p; break; }
			if (*p == ',') { ++p; continue; }
			if (*p != '"') break;
			p = parse_json_string(p, &k);
			if (!p) break;
			p = skip_ws(p);
			if (*p == ':') p = skip_ws(p + 1);
			if (*p == '"') {
				char *v = 0;
				p = parse_json_string(p, &v);
				if (strcmp(k, "name") == 0) { free(nm); nm = v; }
				else if (strcmp(k, "seq") == 0) { free(sq); sq = v; }
				else free(v);
			} else {
				p = skip_json_value(p);
			}
			free(k);
			if (!p) break;
		}
		if (n >= cap) {
			cap = cap ? cap * 2 : 8;
			names = (char **)realloc(names, (size_t)cap * sizeof(char *));
			seqs = (char **)realloc(seqs, (size_t)cap * sizeof(char *));
		}
		names[n] = nm ? nm : strdup("N/A");
		seqs[n] = sq ? sq : strdup("");
		++n;
	}

	a = mmb_aligner_create_from_seqs((const char **)seqs, (const char **)names, n, &w.o, g_last_err, sizeof(g_last_err));
	for (i = 0; i < n; ++i) {
		free(names[i]);
		free(seqs[i]);
	}
	free(names);
	free(seqs);
	wasm_opts_free(&w);
	return a;
}

MMW_EXPORT mmb_aligner_t *mmw_create_from_file_json(const char *ref_path, const char *idx_out_path, const char *opts_json)
{
	wasm_opts_t w;
	mmb_aligner_t *a;
	clear_last_err();
	parse_options_json(opts_json, &w);
	a = mmb_aligner_create_from_file(ref_path, idx_out_path, &w.o, g_last_err, sizeof(g_last_err));
	wasm_opts_free(&w);
	return a;
}

MMW_EXPORT void mmw_destroy(mmb_aligner_t *a)
{
	mmb_aligner_destroy(a);
}

MMW_EXPORT char *mmw_get_meta_json(const mmb_aligner_t *a)
{
	mmb_meta_t m;
	jbuf_t b = {0, 0, 0};
	if (!a) return 0;
	mmb_aligner_get_meta(a, &m);
	jbuf_cstr(&b, "{\"k\":"); jbuf_int(&b, m.k);
	jbuf_cstr(&b, ",\"w\":"); jbuf_int(&b, m.w);
	jbuf_cstr(&b, ",\"isHpc\":"); jbuf_cstr(&b, m.is_hpc ? "true" : "false");
	jbuf_cstr(&b, ",\"hasSeq\":"); jbuf_cstr(&b, m.has_seq ? "true" : "false");
	jbuf_cstr(&b, ",\"isMultipart\":"); jbuf_cstr(&b, m.is_multipart ? "true" : "false");
	jbuf_cstr(&b, ",\"contigCount\":"); jbuf_uint(&b, m.n_seq);
	jbuf_cstr(&b, "}");
	return b.s;
}

MMW_EXPORT char *mmw_get_contigs_json(const mmb_aligner_t *a)
{
	mmb_contig_t *c = 0;
	uint32_t n, i;
	jbuf_t b = {0, 0, 0};
	if (!a) return 0;
	n = mmb_aligner_get_contigs(a, &c);
	jbuf_cstr(&b, "[");
	for (i = 0; i < n; ++i) {
		if (i > 0) jbuf_cstr(&b, ",");
		jbuf_cstr(&b, "{\"name\":"); jbuf_json_str(&b, c[i].name);
		jbuf_cstr(&b, ",\"length\":"); jbuf_uint(&b, c[i].length);
		jbuf_cstr(&b, ",\"isAlt\":"); jbuf_cstr(&b, c[i].is_alt ? "true" : "false");
		jbuf_cstr(&b, "}");
	}
	jbuf_cstr(&b, "]");
	free(c);
	return b.s;
}

MMW_EXPORT char *mmw_get_seq(const mmb_aligner_t *a, const char *name, int start, int end)
{
	int out_len = 0;
	return mmb_aligner_get_seq(a, name, start, end, &out_len);
}

MMW_EXPORT int mmw_save_index(const mmb_aligner_t *a, const char *out_path)
{
	clear_last_err();
	return mmb_aligner_save_index(a, out_path, g_last_err, sizeof(g_last_err));
}

MMW_EXPORT char *mmw_map_json(
	const mmb_aligner_t *a,
	const char *qname,
	const char *seq1,
	const char *qual1,
	const char *seq2,
	const char *qual2,
	int req_cs,
	int req_ds,
	int req_md,
	int req_paf_line,
	int req_sam_line,
	uint32_t extra_lo,
	uint32_t extra_hi,
	int max_frag_len)
{
	mmb_hit_list_t list = {0, 0};
	jbuf_t b = {0, 0, 0};
	int rc, i;
	uint32_t k;

	clear_last_err();
	rc = mmb_aligner_map(
		a, qname,
		seq1, seq1 ? (int)strlen(seq1) : 0, (qual1 && qual1[0]) ? qual1 : 0,
		(seq2 && seq2[0]) ? seq2 : 0, (seq2 && seq2[0]) ? (int)strlen(seq2) : 0, (qual2 && qual2[0]) ? qual2 : 0,
		req_cs, req_ds, req_md, req_paf_line, req_sam_line,
		extra_lo, extra_hi, max_frag_len, &list, g_last_err, sizeof(g_last_err));
	if (rc < 0) return 0;

	jbuf_cstr(&b, "[");
	for (i = 0; i < list.n_hits; ++i) {
		const mmb_hit_t *h = &list.hits[i];
		if (i > 0) jbuf_cstr(&b, ",");
		jbuf_cstr(&b, "{\"contig\":"); jbuf_json_str(&b, h->contig);
		jbuf_cstr(&b, ",\"contigLength\":"); jbuf_uint(&b, h->contig_len);
		jbuf_cstr(&b, ",\"refStart\":"); jbuf_int(&b, h->ref_start);
		jbuf_cstr(&b, ",\"refEnd\":"); jbuf_int(&b, h->ref_end);
		jbuf_cstr(&b, ",\"queryStart\":"); jbuf_int(&b, h->query_start);
		jbuf_cstr(&b, ",\"queryEnd\":"); jbuf_int(&b, h->query_end);
		jbuf_cstr(&b, ",\"strand\":"); jbuf_int(&b, h->strand);
		jbuf_cstr(&b, ",\"transStrand\":"); jbuf_int(&b, h->trans_strand);
		jbuf_cstr(&b, ",\"mapq\":"); jbuf_int(&b, h->mapq);
		jbuf_cstr(&b, ",\"score\":"); jbuf_int(&b, h->score);
		jbuf_cstr(&b, ",\"mlen\":"); jbuf_int(&b, h->mlen);
		jbuf_cstr(&b, ",\"blen\":"); jbuf_int(&b, h->blen);
		jbuf_cstr(&b, ",\"nm\":"); jbuf_int(&b, h->nm);
		jbuf_cstr(&b, ",\"isPrimary\":"); jbuf_cstr(&b, h->is_primary ? "true" : "false");
		jbuf_cstr(&b, ",\"readNum\":"); jbuf_int(&b, h->read_num);
		jbuf_cstr(&b, ",\"cigarRaw\":[");
		for (k = 0; k < h->n_cigar; ++k) {
			if (k > 0) jbuf_cstr(&b, ",");
			jbuf_uint(&b, h->cigar[k]);
		}
		jbuf_cstr(&b, "],\"cs\":"); jbuf_json_str(&b, h->cs);
		jbuf_cstr(&b, ",\"ds\":"); jbuf_json_str(&b, h->ds);
		jbuf_cstr(&b, ",\"md\":"); jbuf_json_str(&b, h->md);
		if (h->paf_line) { jbuf_cstr(&b, ",\"pafLine\":"); jbuf_json_str(&b, h->paf_line); }
		if (h->sam_line) { jbuf_cstr(&b, ",\"samLine\":"); jbuf_json_str(&b, h->sam_line); }
		jbuf_cstr(&b, "}");
	}
	jbuf_cstr(&b, "]");
	mmb_hit_list_free(&list);
	return b.s;
}

static int collect_line_cb(const char *line, size_t len, void *ud)
{
	jbuf_t *b = (jbuf_t *)ud;
	jbuf_puts(b, line, len);
	jbuf_puts(b, "\n", 1);
	return 0;
}

MMW_EXPORT char *mmw_map_files_to_text(
	const mmb_aligner_t *aligner,
	const char *ref_path,
	const char *q1_path,
	const char *q2_path,
	int format,
	const char *output_path,
	const char *opts_json)
{
	wasm_opts_t w;
	const char *qfiles[2];
	int n_q = 0, rc;
	jbuf_t out = {0, 0, 0};

	clear_last_err();
	parse_options_json(opts_json, &w);
	if (q1_path && q1_path[0]) qfiles[n_q++] = q1_path;
	if (q2_path && q2_path[0]) qfiles[n_q++] = q2_path;

	rc = mmb_map_files(
		aligner,
		(ref_path && ref_path[0]) ? ref_path : 0,
		n_q, qfiles,
		(opts_json && opts_json[0]) ? &w.o : 0,
		(mmb_format_t)format,
		(output_path && output_path[0]) ? output_path : 0,
		(output_path && output_path[0]) ? 0 : collect_line_cb,
		&out,
		g_last_err,
		sizeof(g_last_err));
	wasm_opts_free(&w);
	if (rc < 0) {
		free(out.s);
		return 0;
	}
	if (!out.s) {
		out.s = (char *)malloc(1);
		out.s[0] = '\0';
	}
	return out.s;
}

MMW_EXPORT int mmw_build_index_json(const char *ref_path, const char *out_path, const char *opts_json)
{
	wasm_opts_t w;
	int rc;
	clear_last_err();
	parse_options_json(opts_json, &w);
	rc = mmb_build_index(ref_path, out_path, &w.o, g_last_err, sizeof(g_last_err));
	wasm_opts_free(&w);
	return rc;
}

