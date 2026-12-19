#include <ctype.h>
#include <errno.h>
#include <math.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "mm_bridge.h"
#include "mmpriv.h"
#include "bseq.h"
#include "kalloc.h"
#include "khash.h"
#include "kthread.h"

KHASH_MAP_INIT_STR(mmb_str, uint32_t)

struct mmb_aligner_s {
	mm_idx_t *mi;
	mm_idxopt_t iopt;
	mm_mapopt_t mopt;
	mmb_options_t opts;
	int is_multipart;
	int from_seqs;
	char *ref_path;
	char *rg_id;
	char *rg_line;
};

static void set_err(char *err, size_t cap, const char *fmt, ...)
{
	va_list ap;
	if (!err || cap == 0) return;
	va_start(ap, fmt);
	vsnprintf(err, cap, fmt, ap);
	va_end(ap);
	err[cap - 1] = '\0';
}

static char *mmb_strdup(const char *s)
{
	size_t n;
	char *p;
	if (!s) return 0;
	n = strlen(s);
	p = (char *)malloc(n + 1);
	if (p) memcpy(p, s, n + 1);
	return p;
}

static uint64_t combine_u64(uint32_t lo, uint32_t hi)
{
	return ((uint64_t)hi << 32) | (uint64_t)lo;
}

static char *extract_rg_id(const char *rg_raw)
{
	char *escaped, *p, *q, *id;
	size_t i, j, len;
	if (!rg_raw || !rg_raw[0]) return 0;
	len = strlen(rg_raw);
	escaped = (char *)malloc(len + 1);
	if (!escaped) return 0;
	for (i = 0, j = 0; i < len; ++i) {
		if (rg_raw[i] == '\\' && i + 1 < len) {
			++i;
			if (rg_raw[i] == 't') escaped[j++] = '\t';
			else if (rg_raw[i] == '\\') escaped[j++] = '\\';
			else escaped[j++] = rg_raw[i];
		} else {
			escaped[j++] = rg_raw[i];
		}
	}
	escaped[j] = '\0';
	p = strstr(escaped, "\tID:");
	if (!p) {
		free(escaped);
		return 0;
	}
	p += 4;
	for (q = p; *q && *q != '\t' && *q != '\n'; ++q);
	id = (char *)malloc((size_t)(q - p) + 1);
	if (id) {
		memcpy(id, p, (size_t)(q - p));
		id[q - p] = '\0';
	}
	free(escaped);
	return id;
}

static char *format_rg_line(const char *rg_raw)
{
	size_t i, j, len;
	char *out;
	if (!rg_raw || !rg_raw[0]) return 0;
	len = strlen(rg_raw);
	out = (char *)malloc(len + 1);
	if (!out) return 0;
	for (i = 0, j = 0; i < len; ++i) {
		if (rg_raw[i] == '\\' && i + 1 < len) {
			++i;
			if (rg_raw[i] == 't') out[j++] = '\t';
			else if (rg_raw[i] == '\\') out[j++] = '\\';
			else out[j++] = rg_raw[i];
		} else {
			out[j++] = rg_raw[i];
		}
	}
	out[j] = '\0';
	return out;
}

void mmb_options_init(mmb_options_t *o)
{
	memset(o, 0, sizeof(*o));
	o->k = -1;
	o->w = -1;
	o->hpc = -1;
	o->idx_no_seq = -1;
	o->bucket_bits = -1;
	o->mini_batch_size = -1;
	o->batch_size = -1;
	o->max_intron_len = -1;
	o->bw = -1;
	o->bw_long = -1;
	o->max_gap = -1;
	o->max_frag_len = -1;
	o->min_cnt = -1;
	o->min_chain_score = -1;
	o->max_chain_skip = -1;
	o->max_chain_iter = -1;
	o->best_n = -1;
	o->pri_ratio = -1.0f;
	o->mask_level = -1.0f;
	o->mask_len = -1;
	o->a = -1;
	o->b = -1;
	o->q = -1;
	o->e = -1;
	o->q2 = -1;
	o->e2 = -1;
	o->sc_ambi = -1;
	o->transition = -1;
	o->zdrop = -1;
	o->zdrop_inv = -1;
	o->end_bonus = -1;
	o->min_dp_max = -1;
	o->noncan = -1;
	o->junc_bonus = -1;
	o->junc_pen = -1;
	o->splice_strand = -1;
	o->splice_flank = -1;
	o->mid_occ_frac = -1.0f;
	o->mid_occ = -1;
	o->min_mid_occ = -1;
	o->max_mid_occ = -1;
	o->occ_dist = -1;
	o->alt_drop = -1.0f;
	o->spsc_scale = -1.0f;
	o->n_threads = 1;
	o->verbose = 0;
}

const char *mmb_version(void)
{
	return MM_VERSION;
}

int mmb_apply_options(const mmb_options_t *o, mm_idxopt_t *io, mm_mapopt_t *mo, char *err, size_t err_cap)
{
	mm_verbose = o->verbose >= 0 ? o->verbose : 0;
	mm_realtime0 = realtime();
	mm_set_opt(0, io, mo);
	if (o->preset && o->preset[0]) {
		if (mm_set_opt(o->preset, io, mo) < 0) {
			set_err(err, err_cap, "Unknown minimap2 preset: '%s'", o->preset);
			return -1;
		}
	}

	if (o->k > 0) io->k = (short)o->k;
	if (o->w > 0) io->w = (short)o->w;
	if (o->hpc == 1) io->flag |= MM_I_HPC;
	else if (o->hpc == 0) io->flag &= ~MM_I_HPC;
	if (o->idx_no_seq == 1) io->flag |= MM_I_NO_SEQ;
	else if (o->idx_no_seq == 0) io->flag &= ~MM_I_NO_SEQ;
	if (o->bucket_bits > 0) io->bucket_bits = (short)o->bucket_bits;
	if (o->mini_batch_size > 0) {
		io->mini_batch_size = o->mini_batch_size;
		mo->mini_batch_size = o->mini_batch_size;
	}
	if (o->batch_size > 0) io->batch_size = (uint64_t)o->batch_size;

	if (o->bw >= 0) mo->bw = o->bw;
	if (o->bw_long >= 0) mo->bw_long = o->bw_long;
	if (o->max_gap >= 0) mo->max_gap = o->max_gap;
	if (o->max_frag_len >= 0) mo->max_frag_len = o->max_frag_len;
	if (o->min_cnt >= 0) mo->min_cnt = o->min_cnt;
	if (o->min_chain_score >= 0) mo->min_chain_score = o->min_chain_score;
	if (o->max_chain_skip >= 0) mo->max_chain_skip = o->max_chain_skip;
	if (o->max_chain_iter >= 0) mo->max_chain_iter = o->max_chain_iter;
	if (o->best_n >= 0) mo->best_n = o->best_n;
	if (o->pri_ratio >= 0.0f) mo->pri_ratio = o->pri_ratio;
	if (o->mask_level >= 0.0f) mo->mask_level = o->mask_level;
	if (o->mask_len >= 0) mo->mask_len = o->mask_len;

	if (o->a >= 0) mo->a = o->a;
	if (o->b >= 0) mo->b = o->b;
	if (o->q >= 0) mo->q = o->q;
	if (o->e >= 0) mo->e = o->e;
	if (o->q2 >= 0) mo->q2 = o->q2;
	if (o->e2 >= 0) mo->e2 = o->e2;
	if (o->sc_ambi >= 0) mo->sc_ambi = o->sc_ambi;
	if (o->transition >= 0) mo->transition = o->transition;
	if (o->zdrop >= 0) mo->zdrop = o->zdrop;
	if (o->zdrop_inv >= 0) mo->zdrop_inv = o->zdrop_inv;
	if (o->end_bonus >= 0) mo->end_bonus = o->end_bonus;
	if (o->min_dp_max >= 0) mo->min_dp_max = o->min_dp_max;
	if (o->noncan >= 0) mo->noncan = o->noncan;
	if (o->junc_bonus >= 0) mo->junc_bonus = o->junc_bonus;
	if (o->junc_pen >= 0) mo->junc_pen = o->junc_pen;

	if (o->mid_occ_frac >= 0.0f) {
		mo->mid_occ_frac = o->mid_occ_frac;
		mo->mid_occ = 0;
	}
	if (o->mid_occ >= 0) mo->mid_occ = o->mid_occ;
	if (o->min_mid_occ >= 0) mo->min_mid_occ = o->min_mid_occ;
	if (o->max_mid_occ >= 0) mo->max_mid_occ = o->max_mid_occ;
	if (o->occ_dist >= 0) mo->occ_dist = o->occ_dist;
	if (o->alt_drop >= 0.0f) mo->alt_drop = o->alt_drop;

	mo->flag |= (int64_t)combine_u64(o->set_flags_lo, o->set_flags_hi);
	mo->flag &= ~(int64_t)combine_u64(o->clear_flags_lo, o->clear_flags_hi);

	if (o->splice_strand == 0) {
		mo->flag &= ~(MM_F_SPLICE_FOR | MM_F_SPLICE_REV);
	} else if (o->splice_strand == 1) {
		mo->flag |= MM_F_SPLICE | MM_F_SPLICE_FOR;
		mo->flag &= ~MM_F_SPLICE_REV;
	} else if (o->splice_strand == 2) {
		mo->flag |= MM_F_SPLICE | MM_F_SPLICE_REV;
		mo->flag &= ~MM_F_SPLICE_FOR;
	} else if (o->splice_strand == 3) {
		mo->flag |= MM_F_SPLICE | MM_F_SPLICE_FOR | MM_F_SPLICE_REV;
	}

	if (o->splice_flank == 1) mo->flag |= MM_F_SPLICE_FLANK;
	else if (o->splice_flank == 0) mo->flag &= ~MM_F_SPLICE_FLANK;

	if (o->max_intron_len > 0) {
		mo->flag |= MM_F_SPLICE;
		mm_mapopt_max_intron_len(mo, o->max_intron_len);
	}

	if (o->split_prefix && o->split_prefix[0]) {
		mo->split_prefix = o->split_prefix;
	}

	if (mo->best_n == 0) {
		mo->best_n = 5;
		mo->flag |= MM_F_NO_PRINT_2ND;
	}

	if (mm_check_opt(io, mo) < 0) {
		set_err(err, err_cap, "Invalid minimap2 option combination (mm_check_opt failed)");
		return -1;
	}
	return 0;
}

static int load_aux_annotations(mm_idx_t *mi, const mmb_options_t *opts, const mm_mapopt_t *mopt, char *err, size_t err_cap)
{
	if (!mi || !opts) return 0;
	if (opts->junc_bed && opts->junc_bed[0]) {
		mm_idx_bed_read(mi, opts->junc_bed, 1);
		if (mi->I == 0) {
			set_err(err, err_cap, "Failed to load junction BED file: '%s'", opts->junc_bed);
			return -1;
		}
	}
	if (opts->jump_bed && opts->jump_bed[0]) {
		mm_idx_jjump_read(mi, opts->jump_bed, MM_JUNC_ANNO, -1);
		if (mi->J == 0) {
			set_err(err, err_cap, "Failed to load jump BED file: '%s'", opts->jump_bed);
			return -1;
		}
	}
	if (opts->pass1_bed && opts->pass1_bed[0]) {
		mm_idx_jjump_read(mi, opts->pass1_bed, MM_JUNC_MISC, 5);
		if (mi->J == 0) {
			set_err(err, err_cap, "Failed to load pass1 BED file: '%s'", opts->pass1_bed);
			return -1;
		}
	}
	if (opts->spsc_file && opts->spsc_file[0]) {
		float scale = opts->spsc_scale > 0.0f ? opts->spsc_scale : 0.7f;
		mm_idx_spsc_read2(mi, opts->spsc_file, mm_max_spsc_bonus(mopt), scale);
		if (mi->spsc == 0) {
			set_err(err, err_cap, "Failed to load splice score file: '%s'", opts->spsc_file);
			return -1;
		}
	}
	if (opts->alt_file && opts->alt_file[0]) {
		if (mm_idx_alt_read(mi, opts->alt_file) < 0) {
			set_err(err, err_cap, "Failed to load ALT contig list: '%s'", opts->alt_file);
			return -1;
		}
	}
	return 0;
}

mmb_aligner_t *mmb_aligner_create_from_seqs(
	const char **seqs,
	const char **names,
	int n_seq,
	const mmb_options_t *opts,
	char *err,
	size_t err_cap)
{
	mmb_options_t local_opts;
	mmb_aligner_t *a;
	khash_t(mmb_str) *dup_check;
	uint64_t sum_len = 0;
	int i;

	if (n_seq <= 0 || !seqs) {
		set_err(err, err_cap, "Reference must contain at least one sequence");
		return 0;
	}
	if (!opts) {
		mmb_options_init(&local_opts);
		opts = &local_opts;
	}

	a = (mmb_aligner_t *)calloc(1, sizeof(mmb_aligner_t));
	if (!a) {
		set_err(err, err_cap, "Out of memory allocating aligner");
		return 0;
	}
	a->opts = *opts;
	if (opts->rg_line && opts->rg_line[0]) {
		a->rg_line = format_rg_line(opts->rg_line);
		a->rg_id = extract_rg_id(opts->rg_line);
	}

	if (mmb_apply_options(opts, &a->iopt, &a->mopt, err, err_cap) < 0) {
		mmb_aligner_destroy(a);
		return 0;
	}

	/* Validate sequences and check duplicate contig names safely */
	dup_check = kh_init(mmb_str);
	for (i = 0; i < n_seq; ++i) {
		const char *nm = (names && names[i] && names[i][0]) ? names[i] : 0;
		if (!seqs[i]) {
			kh_destroy(mmb_str, dup_check);
			mmb_aligner_destroy(a);
			set_err(err, err_cap, "Sequence %d is NULL", i);
			return 0;
		}
		if (nm) {
			int absent;
			kh_put(mmb_str, dup_check, nm, &absent);
			if (!absent) {
				kh_destroy(mmb_str, dup_check);
				mmb_aligner_destroy(a);
				set_err(err, err_cap, "Duplicate reference contig name: '%s'", nm);
				return 0;
			}
		}
		sum_len += strlen(seqs[i]);
	}
	kh_destroy(mmb_str, dup_check);

	a->mi = mm_idx_str(
		a->iopt.w,
		a->iopt.k,
		(a->iopt.flag & MM_I_HPC) != 0,
		a->iopt.bucket_bits > 0 ? a->iopt.bucket_bits : 14,
		n_seq,
		seqs,
		names
	);
	if (!a->mi) {
		mmb_aligner_destroy(a);
		set_err(err, err_cap, "mm_idx_str failed");
		return 0;
	}
	a->from_seqs = 1;
	if (a->iopt.flag & MM_I_NO_SEQ) a->mi->flag |= MM_I_NO_SEQ;

	mm_mapopt_update(&a->mopt, a->mi);

	/* For tiny in-memory references, don't filter out repetitive k-mers excessively */
	if (sum_len < 1000000 && opts->mid_occ < 0 && opts->mid_occ_frac < 0.0f) {
		if (a->mopt.mid_occ < 1000) a->mopt.mid_occ = 1000;
	}

	if (load_aux_annotations(a->mi, opts, &a->mopt, err, err_cap) < 0) {
		mmb_aligner_destroy(a);
		return 0;
	}

	return a;
}

mmb_aligner_t *mmb_aligner_create_from_file(
	const char *ref_path,
	const char *idx_out_path,
	const mmb_options_t *opts,
	char *err,
	size_t err_cap)
{
	mmb_options_t local_opts;
	mmb_aligner_t *a;
	mm_idx_reader_t *r;
	int n_threads;

	if (!ref_path || !ref_path[0]) {
		set_err(err, err_cap, "Reference path is empty");
		return 0;
	}
	if (!opts) {
		mmb_options_init(&local_opts);
		opts = &local_opts;
	}

	a = (mmb_aligner_t *)calloc(1, sizeof(mmb_aligner_t));
	if (!a) {
		set_err(err, err_cap, "Out of memory allocating aligner");
		return 0;
	}
	a->opts = *opts;
	a->ref_path = mmb_strdup(ref_path);
	if (opts->rg_line && opts->rg_line[0]) {
		a->rg_line = format_rg_line(opts->rg_line);
		a->rg_id = extract_rg_id(opts->rg_line);
	}

	if (mmb_apply_options(opts, &a->iopt, &a->mopt, err, err_cap) < 0) {
		mmb_aligner_destroy(a);
		return 0;
	}

	r = mm_idx_reader_open(ref_path, &a->iopt, (idx_out_path && idx_out_path[0]) ? idx_out_path : 0);
	if (!r) {
		mmb_aligner_destroy(a);
		set_err(err, err_cap, "Failed to open reference file '%s': %s", ref_path, strerror(errno));
		return 0;
	}

	n_threads = opts->n_threads > 0 ? opts->n_threads : 1;
	a->mi = mm_idx_reader_read(r, n_threads);
	if (!a->mi) {
		mm_idx_reader_close(r);
		mmb_aligner_destroy(a);
		set_err(err, err_cap, "Reference file '%s' contains no sequences or is invalid", ref_path);
		return 0;
	}

	if (!mm_idx_reader_eof(r)) {
		a->is_multipart = 1;
		if (idx_out_path && idx_out_path[0]) {
			mm_idx_t *part;
			while ((part = mm_idx_reader_read(r, n_threads)) != 0) {
				mm_idx_destroy(part);
			}
		}
	}
	mm_idx_reader_close(r);

	mm_idx_index_name(a->mi);
	mm_mapopt_update(&a->mopt, a->mi);

	if (load_aux_annotations(a->mi, opts, &a->mopt, err, err_cap) < 0) {
		mmb_aligner_destroy(a);
		return 0;
	}

	return a;
}

void mmb_aligner_destroy(mmb_aligner_t *a)
{
	if (!a) return;
	if (a->mi) mm_idx_destroy(a->mi);
	free(a->ref_path);
	free(a->rg_id);
	free(a->rg_line);
	free(a);
}

void mmb_aligner_get_meta(const mmb_aligner_t *a, mmb_meta_t *out)
{
	if (!a || !a->mi || !out) return;
	out->k = a->mi->k;
	out->w = a->mi->w;
	out->is_hpc = (a->mi->flag & MM_I_HPC) != 0;
	out->has_seq = (a->mi->flag & MM_I_NO_SEQ) == 0;
	out->is_multipart = a->is_multipart;
	out->n_seq = a->mi->n_seq;
}

uint32_t mmb_aligner_get_contigs(const mmb_aligner_t *a, mmb_contig_t **out)
{
	uint32_t i;
	mmb_contig_t *arr;
	if (!a || !a->mi || !out) return 0;
	if (a->mi->n_seq == 0) {
		*out = 0;
		return 0;
	}
	arr = (mmb_contig_t *)calloc(a->mi->n_seq, sizeof(mmb_contig_t));
	for (i = 0; i < a->mi->n_seq; ++i) {
		arr[i].name = a->mi->seq[i].name ? a->mi->seq[i].name : "";
		arr[i].length = a->mi->seq[i].len;
		arr[i].is_alt = a->mi->seq[i].is_alt;
	}
	*out = arr;
	return a->mi->n_seq;
}

char *mmb_aligner_get_seq(const mmb_aligner_t *a, const char *name, int start, int end, int *out_len)
{
	int rid, len, i;
	char *s;
	if (out_len) *out_len = 0;
	if (!a || !a->mi || !name) return 0;
	if (a->mi->flag & MM_I_NO_SEQ) return 0;
	rid = a->from_seqs ? -1 : mm_idx_name2id(a->mi, name);
	if (rid < 0) {
		uint32_t k;
		for (k = 0; k < a->mi->n_seq; ++k) {
			if (a->mi->seq[k].name && strcmp(a->mi->seq[k].name, name) == 0) {
				rid = (int)k;
				break;
			}
		}
	}
	if (rid < 0) return 0;
	if (start < 0) start = 0;
	if (end < 0 || (uint32_t)end > a->mi->seq[rid].len) end = (int)a->mi->seq[rid].len;
	if ((uint32_t)start >= a->mi->seq[rid].len || start >= end) return 0;
	s = (char *)malloc((size_t)(end - start) + 1);
	if (!s) return 0;
	len = mm_idx_getseq(a->mi, (uint32_t)rid, (uint32_t)start, (uint32_t)end, (uint8_t *)s);
	for (i = 0; i < len; ++i) s[i] = "ACGTN"[(uint8_t)s[i]];
	s[len] = '\0';
	if (out_len) *out_len = len;
	return s;
}

int mmb_aligner_save_index(const mmb_aligner_t *a, const char *out_path, char *err, size_t err_cap)
{
	FILE *fp;
	if (!a || !a->mi || !out_path || !out_path[0]) {
		set_err(err, err_cap, "Invalid arguments to save index");
		return -1;
	}
	fp = fopen(out_path, "wb");
	if (!fp) {
		set_err(err, err_cap, "Failed to open '%s' for writing: %s", out_path, strerror(errno));
		return -1;
	}
	mm_idx_dump(fp, a->mi);
	if (ferror(fp)) {
		fclose(fp);
		set_err(err, err_cap, "Write error while saving index to '%s'", out_path);
		return -1;
	}
	fclose(fp);
	return 0;
}

char *mmb_revcomp(const char *seq, int len)
{
	int i;
	char *rev;
	if (!seq || len < 0) return 0;
	rev = (char *)malloc((size_t)len + 1);
	if (!rev) return 0;
	for (i = 0; i < len; ++i)
		rev[len - 1 - i] = (char)seq_comp_table[(uint8_t)seq[i]];
	rev[len] = '\0';
	return rev;
}

static void append_rg_tag(kstring_t *ks, const char *rg_id)
{
	size_t rg_len;
	if (!rg_id || !rg_id[0] || !ks->s) return;
	rg_len = strlen(rg_id);
	if (ks->l + 6 + rg_len + 1 > ks->m) {
		ks->m = ks->l + 6 + rg_len + 1;
		kroundup32(ks->m);
		ks->s = (char *)realloc(ks->s, ks->m);
	}
	memcpy(ks->s + ks->l, "\tRG:Z:", 6);
	ks->l += 6;
	memcpy(ks->s + ks->l, rg_id, rg_len);
	ks->l += rg_len;
	ks->s[ks->l] = '\0';
}

int mmb_aligner_map(
	const mmb_aligner_t *a,
	const char *qname,
	const char *seq1, int len1, const char *qual1,
	const char *seq2, int len2, const char *qual2,
	int req_cs,
	int req_ds,
	int req_md,
	int req_paf_line,
	int req_sam_line,
	uint32_t extra_flags_lo,
	uint32_t extra_flags_hi,
	int max_frag_len,
	mmb_hit_list_t *out,
	char *err,
	size_t err_cap)
{
	mm_mapopt_t opt;
	mm_tbuf_t *tbuf;
	void *km;
	mm_reg1_t *regs = 0;
	int n_regs = 0;
	mm_reg1_t *seg_regs[2] = {0, 0};
	int seg_n_regs[2] = {0, 0};
	mm_bseq1_t bseqs[2];
	char *seq2_rc = 0;
	int do_cs, do_cs_long, do_ds, do_md;
	int i;

	if (!out) return -1;
	memset(out, 0, sizeof(*out));
	if (!a || !a->mi || !seq1 || len1 <= 0) {
		set_err(err, err_cap, "Invalid aligner or empty query sequence");
		return -1;
	}

	opt = a->mopt;
	opt.flag |= (int64_t)combine_u64(extra_flags_lo, extra_flags_hi);
	if (max_frag_len > 0) opt.max_frag_len = max_frag_len;
	if ((opt.flag & MM_F_CIGAR) && (a->mi->flag & MM_I_NO_SEQ)) {
		set_err(err, err_cap, "Index was built with idxNoSeq (--idx-no-seq); base-level alignment/CIGAR is unavailable");
		return -1;
	}

	do_cs = (req_cs > 0) || (req_cs < 0 && (opt.flag & MM_F_OUT_CS));
	do_cs_long = (req_cs == 2) || (req_cs < 0 && (opt.flag & MM_F_OUT_CS_LONG));
	do_ds = (req_ds > 0) || (req_ds < 0 && (opt.flag & MM_F_OUT_DS));
	do_md = (req_md > 0) || (req_md < 0 && (opt.flag & MM_F_OUT_MD));
	if (do_cs || do_ds || do_md) opt.flag |= MM_F_CIGAR;

	memset(bseqs, 0, sizeof(bseqs));
	bseqs[0].name = (char *)(qname && qname[0] ? qname : "query");
	bseqs[0].seq = (char *)seq1;
	bseqs[0].qual = (char *)qual1;
	bseqs[0].l_seq = len1;

	tbuf = mm_tbuf_init();
	if (!tbuf) {
		set_err(err, err_cap, "Failed to allocate thread buffer");
		return -1;
	}

	if (!seq2 || len2 <= 0) {
		regs = mm_map(a->mi, len1, seq1, &n_regs, tbuf, &opt, bseqs[0].name);
		seg_regs[0] = regs;
		seg_n_regs[0] = n_regs;
	} else {
		int qlens[2];
		const char *qseqs[2];
		qlens[0] = len1;
		qlens[1] = len2;
		qseqs[0] = seq1;
		if (opt.pe_ori & 1) {
			seq2_rc = mmb_revcomp(seq2, len2);
			qseqs[1] = seq2_rc;
		} else {
			qseqs[1] = seq2;
		}
		mm_map_frag(a->mi, 2, qlens, qseqs, seg_n_regs, seg_regs, tbuf, &opt, bseqs[0].name);

		/* Restore original orientation for read 2 (matches map.c:514-529) */
		if (opt.pe_ori & 1) {
			for (i = 0; i < seg_n_regs[1]; ++i) {
				mm_reg1_t *r = &seg_regs[1][i];
				int t = r->qs;
				r->qs = len2 - r->qe;
				r->qe = len2 - t;
				r->rev = !r->rev;
				if (r->p) {
					if (r->p->trans_strand == 1) r->p->trans_strand = 2;
					else if (r->p->trans_strand == 2) r->p->trans_strand = 1;
				}
			}
		}
		n_regs = seg_n_regs[0] + seg_n_regs[1];
		bseqs[1].name = bseqs[0].name;
		bseqs[1].seq = (char *)seq2;
		bseqs[1].qual = (char *)qual2;
		bseqs[1].l_seq = len2;
	}

	km = mm_tbuf_get_km(tbuf);
	if (n_regs > 0) {
		int seg_idx, reg_idx, out_idx = 0;
		int n_segs = (seq2 && len2 > 0) ? 2 : 1;
		char *tag_buf = 0;
		int tag_max = 0;
		kstring_t fmt_ks = {0, 0, 0};

		out->hits = (mmb_hit_t *)calloc((size_t)n_regs, sizeof(mmb_hit_t));
		out->n_hits = n_regs;

		for (seg_idx = 0; seg_idx < n_segs; ++seg_idx) {
			const char *cur_seq = (seg_idx == 0) ? seq1 : seq2;
			for (reg_idx = 0; reg_idx < seg_n_regs[seg_idx]; ++reg_idx, ++out_idx) {
				mm_reg1_t *r = &seg_regs[seg_idx][reg_idx];
				mmb_hit_t *h = &out->hits[out_idx];

				h->contig = a->mi->seq[r->rid].name ? a->mi->seq[r->rid].name : "";
				h->contig_len = a->mi->seq[r->rid].len;
				h->ref_start = r->rs;
				h->ref_end = r->re;
				h->query_start = r->qs;
				h->query_end = r->qe;
				h->strand = r->rev ? -1 : 1;
				h->mapq = (uint8_t)r->mapq;
				h->score = r->score;
				h->mlen = r->mlen;
				h->blen = r->blen;
				h->is_primary = (uint8_t)(r->id == r->parent);
				h->read_num = seg_idx + 1;

				if (r->p) {
					h->nm = r->blen - r->mlen + (int32_t)r->p->n_ambi;
					h->trans_strand = r->p->trans_strand == 1 ? 1 : (r->p->trans_strand == 2 ? -1 : 0);
					h->n_cigar = r->p->n_cigar;
					if (r->p->n_cigar > 0) {
						h->cigar = (uint32_t *)malloc(r->p->n_cigar * sizeof(uint32_t));
						memcpy(h->cigar, r->p->cigar, r->p->n_cigar * sizeof(uint32_t));
					}
					if (do_cs) {
						int l = mm_gen_cs(km, &tag_buf, &tag_max, a->mi, r, cur_seq, !do_cs_long);
						h->cs = (char *)malloc((size_t)l + 1);
						memcpy(h->cs, tag_buf, (size_t)l);
						h->cs[l] = '\0';
					}
					if (do_ds) {
						int l = mm_gen_ds(km, &tag_buf, &tag_max, a->mi, r, cur_seq, !do_cs_long);
						h->ds = (char *)malloc((size_t)l + 1);
						memcpy(h->ds, tag_buf, (size_t)l);
						h->ds[l] = '\0';
					}
					if (do_md) {
						int l = mm_gen_MD(km, &tag_buf, &tag_max, a->mi, r, cur_seq);
						h->md = (char *)malloc((size_t)l + 1);
						memcpy(h->md, tag_buf, (size_t)l);
						h->md[l] = '\0';
					}
				} else {
					h->nm = r->blen - r->mlen;
					h->trans_strand = 0;
				}

				if (req_paf_line) {
					mm_write_paf4(&fmt_ks, a->mi, &bseqs[seg_idx], r, km, opt.flag, tbuf->rep_len, n_segs, seg_idx);
					if (fmt_ks.s) h->paf_line = mmb_strdup(fmt_ks.s);
				}
				if (req_sam_line) {
					int64_t sam_flag = opt.flag | MM_F_OUT_SAM;
					if (do_cs) sam_flag |= MM_F_OUT_CS;
					if (do_cs_long) sam_flag |= MM_F_OUT_CS_LONG;
					if (do_ds) sam_flag |= MM_F_OUT_DS;
					if (do_md) sam_flag |= MM_F_OUT_MD;
					mm_write_sam3(&fmt_ks, a->mi, &bseqs[seg_idx], seg_idx, reg_idx, n_segs,
					              seg_n_regs, (const mm_reg1_t *const *)seg_regs, km, sam_flag, tbuf->rep_len);
					if (a->rg_id) append_rg_tag(&fmt_ks, a->rg_id);
					if (fmt_ks.s) h->sam_line = mmb_strdup(fmt_ks.s);
				}
			}
		}
		free(tag_buf);
		free(fmt_ks.s);
	}

	if (!seq2 || len2 <= 0) {
		for (i = 0; i < seg_n_regs[0]; ++i) free(seg_regs[0][i].p);
		free(seg_regs[0]);
	} else {
		for (i = 0; i < seg_n_regs[0]; ++i) free(seg_regs[0][i].p);
		for (i = 0; i < seg_n_regs[1]; ++i) free(seg_regs[1][i].p);
		free(seg_regs[0]);
		free(seg_regs[1]);
	}
	free(seq2_rc);
	mm_tbuf_destroy(tbuf);
	return 0;
}

void mmb_hit_list_free(mmb_hit_list_t *list)
{
	int i;
	if (!list) return;
	for (i = 0; i < list->n_hits; ++i) {
		free(list->hits[i].cigar);
		free(list->hits[i].cs);
		free(list->hits[i].ds);
		free(list->hits[i].md);
		free(list->hits[i].paf_line);
		free(list->hits[i].sam_line);
	}
	free(list->hits);
	list->hits = 0;
	list->n_hits = 0;
}

/* ============================================================================
 * File-to-file / callback streaming pipeline (never touches stdout!)
 * ============================================================================ */

typedef struct {
	int n_fp;
	mm_bseq_file_t **fp;
	uint32_t n_processed;
	const mm_mapopt_t *opt;
	const mm_idx_t *mi;
	int n_threads;
	int64_t mini_batch_size;
	mmb_format_t format;
	FILE *fp_out;
	mmb_line_cb line_cb;
	void *user_data;
	const char *rg_id;
	int aborted;
	int n_parts;
	FILE *fp_split;
	FILE **fp_parts;
	uint32_t *rid_shift;
	kstring_t str;
} mmb_pipe_t;

typedef struct {
	const mmb_pipe_t *p;
	int n_seq, n_frag;
	int *n_reg, *seg_off, *n_seg, *rep_len, *frag_gap;
	mm_bseq1_t *seq;
	mm_reg1_t **reg;
	mm_tbuf_t **buf;
} mmb_step_t;

static int emit_line(mmb_pipe_t *p, const char *s, size_t len)
{
	if (!s || p->aborted) return 0;
	if (p->fp_out) {
		fwrite(s, 1, len, p->fp_out);
		fputc('\n', p->fp_out);
	}
	if (p->line_cb) {
		if (p->line_cb(s, len, p->user_data) != 0) {
			p->aborted = 1;
			return -1;
		}
	}
	return 0;
}

static void ks_append(kstring_t *ks, const char *s, size_t len)
{
	if (ks->l + len + 1 > ks->m) {
		ks->m = ks->l + len + 1;
		kroundup32(ks->m);
		ks->s = (char *)realloc(ks->s, ks->m);
	}
	memcpy(ks->s + ks->l, s, len);
	ks->l += len;
	ks->s[ks->l] = '\0';
}

static void emit_sam_header(mmb_pipe_t *p, const mm_idx_t *mi)
{
	kstring_t hdr = {0, 0, 0};
	uint32_t i;
	char buf[64];

	p->str.l = 0;
	emit_line(p, "@HD\tVN:1.6\tSO:unsorted\tGO:query", 31);
	if (mi) {
		for (i = 0; i < mi->n_seq; ++i) {
			hdr.l = 0;
			snprintf(buf, sizeof(buf), "%u", mi->seq[i].len);
			ks_append(&hdr, "@SQ\tSN:", 7);
			ks_append(&hdr, mi->seq[i].name, strlen(mi->seq[i].name));
			ks_append(&hdr, "\tLN:", 4);
			ks_append(&hdr, buf, strlen(buf));
			emit_line(p, hdr.s, hdr.l);
		}
	}
	hdr.l = 0;
	ks_append(&hdr, "@PG\tID:minimap2\tPN:minimap2\tVN:", 31);
	ks_append(&hdr, MM_VERSION, strlen(MM_VERSION));
	emit_line(p, hdr.s, hdr.l);
	free(hdr.s);
}

static void mmb_worker_for(void *_data, long i, int tid)
{
	mmb_step_t *s = (mmb_step_t *)_data;
	int qlens[MM_MAX_SEG], j, off = s->seg_off[i], pe_ori = s->p->opt->pe_ori;
	const char *qseqs[MM_MAX_SEG];
	mm_tbuf_t *b = s->buf[tid];

	if (s->n_seg[i] > MM_MAX_SEG) return;
	for (j = 0; j < s->n_seg[i]; ++j) {
		if (s->n_seg[i] == 2 && ((j == 0 && (pe_ori >> 1 & 1)) || (j == 1 && (pe_ori & 1))))
			mm_revcomp_bseq(&s->seq[off + j]);
		qlens[j] = s->seq[off + j].l_seq;
		qseqs[j] = s->seq[off + j].seq;
	}
	if (s->n_seg[i] == 1) {
		s->reg[off] = mm_map(s->p->mi, qlens[0], qseqs[0], &s->n_reg[off], b, s->p->opt, s->seq[off].name);
		s->rep_len[off] = b->rep_len;
		s->frag_gap[off] = b->frag_gap;
	} else {
		mm_map_frag(s->p->mi, s->n_seg[i], qlens, qseqs, &s->n_reg[off], &s->reg[off], b, s->p->opt, s->seq[off].name);
		for (j = 0; j < s->n_seg[i]; ++j) {
			s->rep_len[off + j] = b->rep_len;
			s->frag_gap[off + j] = b->frag_gap;
		}
	}
	for (j = 0; j < s->n_seg[i]; ++j) {
		if (s->n_seg[i] == 2 && ((j == 0 && (pe_ori >> 1 & 1)) || (j == 1 && (pe_ori & 1)))) {
			int k, t;
			mm_revcomp_bseq(&s->seq[off + j]);
			for (k = 0; k < s->n_reg[off + j]; ++k) {
				mm_reg1_t *r = &s->reg[off + j][k];
				t = r->qs;
				r->qs = qlens[j] - r->qe;
				r->qe = qlens[j] - t;
				r->rev = !r->rev;
				if (r->p) {
					if (r->p->trans_strand == 1) r->p->trans_strand = 2;
					else if (r->p->trans_strand == 2) r->p->trans_strand = 1;
				}
			}
		}
	}
}

static void mmb_merge_hits(mmb_step_t *s)
{
	int f, i, k0, k, max_seg = 0, *n_reg_part, *rep_len_part, *frag_gap_part, *qlens;
	void *km;
	FILE **fp = s->p->fp_parts;
	const mm_mapopt_t *opt = s->p->opt;

	km = km_init();
	for (f = 0; f < s->n_frag; ++f)
		max_seg = max_seg > s->n_seg[f] ? max_seg : s->n_seg[f];
	qlens = CALLOC(int, max_seg + s->p->n_parts * 3);
	n_reg_part = qlens + max_seg;
	rep_len_part = n_reg_part + s->p->n_parts;
	frag_gap_part = rep_len_part + s->p->n_parts;
	for (f = 0, k = k0 = 0; f < s->n_frag; ++f) {
		k0 = k;
		for (i = 0; i < s->n_seg[f]; ++i, ++k) {
			int j, l, t, rep_len = 0;
			qlens[i] = s->seq[k].l_seq;
			for (j = 0, s->n_reg[k] = 0; j < s->p->n_parts; ++j) {
				mm_err_fread(&n_reg_part[j],    sizeof(int), 1, fp[j]);
				mm_err_fread(&rep_len_part[j],  sizeof(int), 1, fp[j]);
				mm_err_fread(&frag_gap_part[j], sizeof(int), 1, fp[j]);
				s->n_reg[k] += n_reg_part[j];
				if (rep_len < rep_len_part[j])
					rep_len = rep_len_part[j];
			}
			s->reg[k] = CALLOC(mm_reg1_t, s->n_reg[k]);
			for (j = 0, l = 0; j < s->p->n_parts; ++j) {
				for (t = 0; t < n_reg_part[j]; ++t, ++l) {
					mm_reg1_t *r = &s->reg[k][l];
					uint32_t capacity;
					mm_err_fread(r, sizeof(mm_reg1_t), 1, fp[j]);
					r->rid += s->p->rid_shift[j];
					if (opt->flag & MM_F_CIGAR) {
						mm_err_fread(&capacity, 4, 1, fp[j]);
						r->p = (mm_extra_t *)calloc(capacity, 4);
						r->p->capacity = capacity;
						mm_err_fread(r->p, r->p->capacity, 4, fp[j]);
					}
				}
			}
			if (!(opt->flag & MM_F_SR) && s->seq[k].l_seq >= opt->rank_min_len)
				mm_update_dp_max(s->seq[k].l_seq, s->n_reg[k], s->reg[k], opt->rank_frac, opt->a, opt->b);
			for (j = 0; j < s->n_reg[k]; ++j) {
				mm_reg1_t *r = &s->reg[k][j];
				if (r->p) r->p->dp_max2 = 0;
				r->subsc = 0;
				r->n_sub = 0;
			}
			mm_hit_sort(km, &s->n_reg[k], s->reg[k], opt->alt_drop);
			mm_set_parent(km, opt->mask_level, opt->mask_len, s->n_reg[k], s->reg[k], opt->a * 2 + opt->b, opt->flag & MM_F_HARD_MLEVEL, opt->alt_drop);
			if (!(opt->flag & MM_F_ALL_CHAINS)) {
				mm_select_sub(km, opt->pri_ratio, s->p->mi->k * 2, opt->best_n, 0, opt->max_gap * 0.8f, &s->n_reg[k], s->reg[k]);
				mm_set_sam_pri(s->n_reg[k], s->reg[k]);
			}
			mm_set_mapq2(km, s->n_reg[k], s->reg[k], opt->min_chain_score, opt->a, rep_len, !!(opt->flag & (MM_F_SR | MM_F_SR_RNA)), !!(opt->flag & MM_F_SPLICE));
		}
		if (s->n_seg[f] == 2 && opt->pe_ori >= 0 && (opt->flag & MM_F_CIGAR))
			mm_pair(km, frag_gap_part[0], opt->pe_bonus, opt->a * 2 + opt->b, opt->a, qlens, &s->n_reg[k0], &s->reg[k0]);
	}
	free(qlens);
	km_destroy(km);
}

static void *mmb_worker_pipeline(void *shared, int step, void *in)
{
	int i, j, k;
	mmb_pipe_t *p = (mmb_pipe_t *)shared;
	if (step == 0) {
		int with_qual = (p->format == MMB_FMT_SAM && !(p->opt->flag & MM_F_NO_QUAL));
		int with_comment = !!(p->opt->flag & MM_F_COPY_COMMENT);
		int frag_mode = (p->n_fp > 1 || !!(p->opt->flag & MM_F_FRAG_MODE));
		mmb_step_t *s;
		if (p->aborted) return 0;
		s = (mmb_step_t *)calloc(1, sizeof(mmb_step_t));
		if (p->n_fp > 1) s->seq = mm_bseq_read_frag2(p->n_fp, p->fp, p->mini_batch_size, with_qual, with_comment, &s->n_seq);
		else s->seq = mm_bseq_read3(p->fp[0], p->mini_batch_size, with_qual, with_comment, frag_mode, &s->n_seq);
		if (s->seq) {
			s->p = p;
			for (i = 0; i < s->n_seq; ++i)
				s->seq[i].rid = (int)(p->n_processed++);
			s->buf = (mm_tbuf_t **)calloc((size_t)p->n_threads, sizeof(mm_tbuf_t *));
			for (i = 0; i < p->n_threads; ++i)
				s->buf[i] = mm_tbuf_init();
			s->n_reg = (int *)calloc((size_t)(5 * s->n_seq), sizeof(int));
			s->seg_off = s->n_reg + s->n_seq;
			s->n_seg = s->seg_off + s->n_seq;
			s->rep_len = s->n_seg + s->n_seq;
			s->frag_gap = s->rep_len + s->n_seq;
			s->reg = (mm_reg1_t **)calloc((size_t)s->n_seq, sizeof(mm_reg1_t *));
			for (i = 1, j = 0; i <= s->n_seq; ++i) {
				if (i == s->n_seq || !frag_mode || !mm_qname_same(s->seq[i - 1].name, s->seq[i].name)) {
					s->n_seg[s->n_frag] = i - j;
					s->seg_off[s->n_frag++] = j;
					j = i;
				}
			}
			return s;
		} else {
			free(s);
		}
	} else if (step == 1) {
		if (p->n_parts > 0) mmb_merge_hits((mmb_step_t *)in);
		else kt_for(p->n_threads, mmb_worker_for, in, ((mmb_step_t *)in)->n_frag);
		return in;
	} else if (step == 2) {
		void *km = 0;
		mmb_step_t *s = (mmb_step_t *)in;
		const mm_idx_t *mi = p->mi;
		for (i = 0; i < p->n_threads; ++i) mm_tbuf_destroy(s->buf[i]);
		free(s->buf);
		if ((p->opt->flag & MM_F_OUT_CS) && !(mm_dbg_flag & MM_DBG_NO_KALLOC)) km = km_init();
		for (k = 0; k < s->n_frag && !p->aborted; ++k) {
			int seg_st = s->seg_off[k], seg_en = s->seg_off[k] + s->n_seg[k];
			for (i = seg_st; i < seg_en && !p->aborted; ++i) {
				mm_bseq1_t *t = &s->seq[i];
				if (p->fp_split && p->n_parts == 0) {
					mm_err_fwrite(&s->n_reg[i],    sizeof(int), 1, p->fp_split);
					mm_err_fwrite(&s->rep_len[i],  sizeof(int), 1, p->fp_split);
					mm_err_fwrite(&s->frag_gap[i], sizeof(int), 1, p->fp_split);
					for (j = 0; j < s->n_reg[i]; ++j) {
						mm_reg1_t *r = &s->reg[i][j];
						mm_err_fwrite(r, sizeof(mm_reg1_t), 1, p->fp_split);
						if (p->opt->flag & MM_F_CIGAR) {
							mm_err_fwrite(&r->p->capacity, 4, 1, p->fp_split);
							mm_err_fwrite(r->p, r->p->capacity, 4, p->fp_split);
						}
					}
				} else if (p->format == MMB_FMT_JUNC || (p->opt->flag & MM_F_OUT_JUNC)) {
					for (j = 0; j < s->n_reg[i]; ++j) {
						const mm_reg1_t *r = &s->reg[i][j];
						if (r->id != r->parent || r->mapq < 10) continue;
						mm_write_junc(&p->str, mi, t, r);
						if (p->str.l > 0) emit_line(p, p->str.s, p->str.l);
					}
				} else if (s->n_reg[i] > 0) {
					for (j = 0; j < s->n_reg[i] && !p->aborted; ++j) {
						const mm_reg1_t *r = &s->reg[i][j];
						if ((p->opt->flag & MM_F_NO_PRINT_2ND) && r->id != r->parent)
							continue;
						if (p->format == MMB_FMT_SAM) {
							mm_write_sam3(&p->str, mi, t, i - seg_st, j, s->n_seg[k], &s->n_reg[seg_st], (const mm_reg1_t *const *)&s->reg[seg_st], km, p->opt->flag | MM_F_OUT_SAM, s->rep_len[i]);
							if (p->rg_id) append_rg_tag(&p->str, p->rg_id);
						} else {
							mm_write_paf4(&p->str, mi, t, r, km, p->opt->flag, s->rep_len[i], s->n_seg[k], i - seg_st);
						}
						emit_line(p, p->str.s, p->str.l);
					}
				} else if ((p->opt->flag & MM_F_PAF_NO_HIT) || (p->format == MMB_FMT_SAM && !(p->opt->flag & MM_F_SAM_HIT_ONLY))) {
					if (p->format == MMB_FMT_SAM) {
						mm_write_sam3(&p->str, mi, t, i - seg_st, -1, s->n_seg[k], &s->n_reg[seg_st], (const mm_reg1_t *const *)&s->reg[seg_st], km, p->opt->flag | MM_F_OUT_SAM, s->rep_len[i]);
						if (p->rg_id) append_rg_tag(&p->str, p->rg_id);
					} else {
						mm_write_paf4(&p->str, mi, t, 0, 0, p->opt->flag, s->rep_len[i], s->n_seg[k], i - seg_st);
					}
					emit_line(p, p->str.s, p->str.l);
				}
			}
			for (i = seg_st; i < seg_en; ++i) {
				for (j = 0; j < s->n_reg[i]; ++j) free(s->reg[i][j].p);
				free(s->reg[i]);
				free(s->seq[i].seq);
				free(s->seq[i].name);
				free(s->seq[i].qual);
				free(s->seq[i].comment);
			}
		}
		free(s->reg);
		free(s->n_reg);
		free(s->seq);
		km_destroy(km);
		free(s);
	}
	return 0;
}

static mm_bseq_file_t **open_query_files(int n, const char **fn, char *err, size_t err_cap)
{
	mm_bseq_file_t **fp = (mm_bseq_file_t **)calloc((size_t)n, sizeof(mm_bseq_file_t *));
	int i, j;
	for (i = 0; i < n; ++i) {
		fp[i] = mm_bseq_open(fn[i]);
		if (!fp[i]) {
			set_err(err, err_cap, "Failed to open query file '%s': %s", fn[i], strerror(errno));
			for (j = 0; j < i; ++j) mm_bseq_close(fp[j]);
			free(fp);
			return 0;
		}
	}
	return fp;
}

int mmb_map_files(
	const mmb_aligner_t *aligner,
	const char *ref_path,
	int n_query_files,
	const char **query_files,
	const mmb_options_t *opts,
	mmb_format_t format,
	const char *output_path,
	mmb_line_cb line_cb,
	void *user_data,
	char *err,
	size_t err_cap)
{
	mmb_options_t local_opts;
	mm_idxopt_t iopt;
	mm_mapopt_t mopt;
	FILE *fp_out = 0;
	char *rg_id = 0;
	char *rg_line = 0;
	char *auto_split_prefix = 0;
	int n_threads, pl_threads, i;

	if (n_query_files <= 0 || !query_files) {
		set_err(err, err_cap, "At least one query file must be provided");
		return -1;
	}
	if (!opts) {
		if (aligner) opts = &aligner->opts;
		else {
			mmb_options_init(&local_opts);
			opts = &local_opts;
		}
	}

	if (output_path && output_path[0]) {
		fp_out = fopen(output_path, "wb");
		if (!fp_out) {
			set_err(err, err_cap, "Failed to open output file '%s': %s", output_path, strerror(errno));
			return -1;
		}
	}

	if (opts->rg_line && opts->rg_line[0]) {
		rg_id = extract_rg_id(opts->rg_line);
		rg_line = format_rg_line(opts->rg_line);
	} else if (aligner && aligner->rg_id) {
		rg_id = mmb_strdup(aligner->rg_id);
		rg_line = mmb_strdup(aligner->rg_line);
	}

	n_threads = opts->n_threads > 0 ? opts->n_threads : 1;

	/* Fast path: reuse single-part in-memory index from aligner */
	if (aligner && aligner->mi && !aligner->is_multipart) {
		mmb_pipe_t pl;
		memset(&pl, 0, sizeof(pl));
		mopt = aligner->mopt;
		if (format == MMB_FMT_SAM) mopt.flag |= MM_F_OUT_SAM | MM_F_CIGAR;
		else if (format == MMB_FMT_JUNC) mopt.flag |= MM_F_OUT_JUNC | MM_F_CIGAR;

		if ((mopt.flag & MM_F_CIGAR) && (aligner->mi->flag & MM_I_NO_SEQ)) {
			if (fp_out) fclose(fp_out);
			free(rg_id);
			free(rg_line);
			set_err(err, err_cap, "Prebuilt index has no sequences (--idx-no-seq); cannot output CIGAR/SAM");
			return -1;
		}

		pl.n_fp = n_query_files;
		pl.fp = open_query_files(n_query_files, query_files, err, err_cap);
		if (!pl.fp) {
			if (fp_out) fclose(fp_out);
			free(rg_id);
			free(rg_line);
			return -1;
		}
		pl.opt = &mopt;
		pl.mi = aligner->mi;
		pl.n_threads = n_threads;
		pl.mini_batch_size = mopt.mini_batch_size;
		pl.format = format;
		pl.fp_out = fp_out;
		pl.line_cb = line_cb;
		pl.user_data = user_data;
		pl.rg_id = rg_id;

		if (format == MMB_FMT_SAM) {
			emit_sam_header(&pl, aligner->mi);
			if (rg_line) emit_line(&pl, rg_line, strlen(rg_line));
		}

		pl_threads = n_threads == 1 ? 1 : ((mopt.flag & MM_F_2_IO_THREADS) ? 3 : 2);
		kt_pipeline(pl_threads, mmb_worker_pipeline, &pl, 3);

		free(pl.str.s);
		for (i = 0; i < pl.n_fp; ++i) mm_bseq_close(pl.fp[i]);
		free(pl.fp);
		if (fp_out) fclose(fp_out);
		free(rg_id);
		free(rg_line);
		return 0;
	}

	/* Multi-part or standalone reference file path */
	{
		const char *rpath = (ref_path && ref_path[0]) ? ref_path : (aligner ? aligner->ref_path : 0);
		mm_idx_reader_t *idx_rdr;
		mm_idx_t *mi;
		int n_parts = 0;

		if (!rpath) {
			if (fp_out) fclose(fp_out);
			free(rg_id);
			free(rg_line);
			set_err(err, err_cap, "Reference path is required for file mapping");
			return -1;
		}

		if (mmb_apply_options(opts, &iopt, &mopt, err, err_cap) < 0) {
			if (fp_out) fclose(fp_out);
			free(rg_id);
			free(rg_line);
			return -1;
		}
		if (format == MMB_FMT_SAM) mopt.flag |= MM_F_OUT_SAM | MM_F_CIGAR;
		else if (format == MMB_FMT_JUNC) mopt.flag |= MM_F_OUT_JUNC | MM_F_CIGAR;

		idx_rdr = mm_idx_reader_open(rpath, &iopt, 0);
		if (!idx_rdr) {
			if (fp_out) fclose(fp_out);
			free(rg_id);
			free(rg_line);
			set_err(err, err_cap, "Failed to open reference '%s': %s", rpath, strerror(errno));
			return -1;
		}

		while ((mi = mm_idx_reader_read(idx_rdr, n_threads)) != 0) {
			mmb_pipe_t pl;
			memset(&pl, 0, sizeof(pl));
			if ((mopt.flag & MM_F_CIGAR) && (mi->flag & MM_I_NO_SEQ)) {
				mm_idx_destroy(mi);
				mm_idx_reader_close(idx_rdr);
				if (fp_out) fclose(fp_out);
				free(rg_id);
				free(rg_line);
				free(auto_split_prefix);
				set_err(err, err_cap, "Prebuilt index has no sequences (--idx-no-seq); cannot output CIGAR/SAM");
				return -1;
			}

			/* Auto-enable split_prefix if multi-part index is detected */
			if (idx_rdr->n_parts == 1 && !mm_idx_reader_eof(idx_rdr) && !mopt.split_prefix) {
				if (output_path && output_path[0]) {
					auto_split_prefix = (char *)malloc(strlen(output_path) + 32);
					sprintf(auto_split_prefix, "%s.%p.split", output_path, (void *)idx_rdr);
				} else {
					auto_split_prefix = (char *)malloc(48);
					sprintf(auto_split_prefix, "mm2split_%p.tmp", (void *)idx_rdr);
				}
				mopt.split_prefix = auto_split_prefix;
			}

			mm_mapopt_update(&mopt, mi);
			load_aux_annotations(mi, opts, &mopt, err, err_cap);

			pl.n_fp = n_query_files;
			pl.fp = open_query_files(n_query_files, query_files, err, err_cap);
			if (!pl.fp) {
				mm_idx_destroy(mi);
				mm_idx_reader_close(idx_rdr);
				if (fp_out) fclose(fp_out);
				free(rg_id);
				free(rg_line);
				free(auto_split_prefix);
				return -1;
			}

			if (format == MMB_FMT_SAM && idx_rdr->n_parts == 1 && mm_idx_reader_eof(idx_rdr) && !mopt.split_prefix) {
				emit_sam_header(&pl, mi);
				if (rg_line) emit_line(&pl, rg_line, strlen(rg_line));
			}

			pl.opt = &mopt;
			pl.mi = mi;
			pl.n_threads = n_threads;
			pl.mini_batch_size = mopt.mini_batch_size;
			pl.format = format;
			pl.fp_out = fp_out;
			pl.line_cb = line_cb;
			pl.user_data = user_data;
			pl.rg_id = rg_id;
			if (mopt.split_prefix) pl.fp_split = mm_split_init(mopt.split_prefix, mi);

			pl_threads = n_threads == 1 ? 1 : ((mopt.flag & MM_F_2_IO_THREADS) ? 3 : 2);
			kt_pipeline(pl_threads, mmb_worker_pipeline, &pl, 3);

			free(pl.str.s);
			if (pl.fp_split) fclose(pl.fp_split);
			for (i = 0; i < pl.n_fp; ++i) mm_bseq_close(pl.fp[i]);
			free(pl.fp);
			mm_idx_destroy(mi);
		}

		n_parts = idx_rdr->n_parts;
		mm_idx_reader_close(idx_rdr);

		if (mopt.split_prefix && n_parts > 0) {
			mmb_pipe_t pl;
			mm_idx_t *merged_mi;
			memset(&pl, 0, sizeof(pl));
			pl.n_fp = n_query_files;
			pl.fp = open_query_files(n_query_files, query_files, err, err_cap);
			if (pl.fp) {
				pl.opt = &mopt;
				pl.mini_batch_size = mopt.mini_batch_size;
				pl.n_threads = 1;
				pl.format = format;
				pl.fp_out = fp_out;
				pl.line_cb = line_cb;
				pl.user_data = user_data;
				pl.rg_id = rg_id;
				pl.n_parts = n_parts;
				pl.fp_parts = CALLOC(FILE *, n_parts);
				pl.rid_shift = CALLOC(uint32_t, n_parts);
				pl.mi = merged_mi = mm_split_merge_prep(mopt.split_prefix, n_parts, pl.fp_parts, pl.rid_shift);
				if (merged_mi) {
					for (i = n_parts - 1; i > 0; --i)
						pl.rid_shift[i] = pl.rid_shift[i - 1];
					for (pl.rid_shift[0] = 0, i = 1; i < n_parts; ++i)
						pl.rid_shift[i] += pl.rid_shift[i - 1];
					if (format == MMB_FMT_SAM) {
						emit_sam_header(&pl, merged_mi);
						if (rg_line) emit_line(&pl, rg_line, strlen(rg_line));
					}
					kt_pipeline(2, mmb_worker_pipeline, &pl, 3);
					mm_idx_destroy(merged_mi);
				}
				free(pl.str.s);
				for (i = 0; i < n_parts; ++i) {
					if (pl.fp_parts[i]) fclose(pl.fp_parts[i]);
				}
				free(pl.fp_parts);
				free(pl.rid_shift);
				for (i = 0; i < pl.n_fp; ++i) mm_bseq_close(pl.fp[i]);
				free(pl.fp);
			}
			mm_split_rm_tmp(mopt.split_prefix, n_parts);
		}
	}

	if (fp_out) fclose(fp_out);
	free(rg_id);
	free(rg_line);
	free(auto_split_prefix);
	return 0;
}

int mmb_build_index(
	const char *ref_path,
	const char *out_path,
	const mmb_options_t *opts,
	char *err,
	size_t err_cap)
{
	mmb_options_t local_opts;
	mm_idxopt_t iopt;
	mm_mapopt_t mopt;
	mm_idx_reader_t *r;
	mm_idx_t *mi;
	int n_threads, n_parts = 0;

	if (!ref_path || !ref_path[0] || !out_path || !out_path[0]) {
		set_err(err, err_cap, "Reference path and output index path are required");
		return -1;
	}
	if (!opts) {
		mmb_options_init(&local_opts);
		opts = &local_opts;
	}
	if (mmb_apply_options(opts, &iopt, &mopt, err, err_cap) < 0) {
		return -1;
	}

	r = mm_idx_reader_open(ref_path, &iopt, out_path);
	if (!r) {
		set_err(err, err_cap, "Failed to open reference '%s': %s", ref_path, strerror(errno));
		return -1;
	}
	n_threads = opts->n_threads > 0 ? opts->n_threads : 1;
	while ((mi = mm_idx_reader_read(r, n_threads)) != 0) {
		++n_parts;
		mm_idx_destroy(mi);
	}
	mm_idx_reader_close(r);
	if (n_parts == 0) {
		set_err(err, err_cap, "Reference '%s' yielded no index parts", ref_path);
		return -1;
	}
	return 0;
}
