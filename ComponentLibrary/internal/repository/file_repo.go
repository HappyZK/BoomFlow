package repository

import (
	"database/sql"

	"boomflow/component-library/internal/model"
)

type FileRepo struct {
	db *sql.DB
}

func NewFileRepo(db *sql.DB) *FileRepo {
	return &FileRepo{db: db}
}

func (r *FileRepo) ListByComponent(componentID int64) ([]model.ComponentFile, error) {
	rows, err := r.db.Query(`
		SELECT id, component_id, file_type, original_name, stored_path, file_size, sha256, uploaded_at
		FROM component_files WHERE component_id = ? ORDER BY file_type, original_name
	`, componentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var items []model.ComponentFile
	for rows.Next() {
		var f model.ComponentFile
		if err := rows.Scan(&f.ID, &f.ComponentID, &f.FileType, &f.OriginalName,
			&f.StoredPath, &f.FileSize, &f.SHA256, &f.UploadedAt); err != nil {
			return nil, err
		}
		items = append(items, f)
	}
	return items, rows.Err()
}

func (r *FileRepo) GetByID(id int64) (*model.ComponentFile, error) {
	f := &model.ComponentFile{}
	err := r.db.QueryRow(`
		SELECT id, component_id, file_type, original_name, stored_path, file_size, sha256, uploaded_at
		FROM component_files WHERE id = ?
	`, id).Scan(&f.ID, &f.ComponentID, &f.FileType, &f.OriginalName,
		&f.StoredPath, &f.FileSize, &f.SHA256, &f.UploadedAt)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return f, err
}

func (r *FileRepo) Create(f *model.ComponentFile) error {
	result, err := r.db.Exec(`
		INSERT INTO component_files (component_id, file_type, original_name, stored_path, file_size, sha256)
		VALUES (?, ?, ?, ?, ?, ?)
	`, f.ComponentID, f.FileType, f.OriginalName, f.StoredPath, f.FileSize, f.SHA256)
	if err != nil {
		return err
	}
	f.ID, _ = result.LastInsertId()
	return nil
}

func (r *FileRepo) Delete(id int64) error {
	_, err := r.db.Exec("DELETE FROM component_files WHERE id = ?", id)
	return err
}
