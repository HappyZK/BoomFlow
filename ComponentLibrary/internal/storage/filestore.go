package storage

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"os"
	"path/filepath"
)

type FileStore struct {
	rootDir string
}

func NewFileStore(rootDir string) (*FileStore, error) {
	if err := os.MkdirAll(rootDir, 0755); err != nil {
		return nil, fmt.Errorf("create storage root: %w", err)
	}
	return &FileStore{rootDir: rootDir}, nil
}

func (fs *FileStore) componentDir(componentID int64) string {
	return filepath.Join(fs.rootDir, fmt.Sprintf("%d", componentID))
}

func (fs *FileStore) Store(componentID int64, filename string, reader io.Reader) (storedPath string, fileSize int64, checksum string, err error) {
	dir := fs.componentDir(componentID)
	if err := os.MkdirAll(dir, 0755); err != nil {
		return "", 0, "", fmt.Errorf("create component dir: %w", err)
	}

	relPath := filepath.Join(fmt.Sprintf("%d", componentID), filename)
	absPath := filepath.Join(fs.rootDir, relPath)

	tmpPath := absPath + ".tmp"
	file, err := os.Create(tmpPath)
	if err != nil {
		return "", 0, "", fmt.Errorf("create temp file: %w", err)
	}
	defer func() {
		if err != nil {
			file.Close()
			os.Remove(tmpPath)
		}
	}()

	hasher := sha256.New()
	writer := io.MultiWriter(file, hasher)
	written, err := io.Copy(writer, reader)
	if err != nil {
		return "", 0, "", fmt.Errorf("write file: %w", err)
	}
	if err := file.Close(); err != nil {
		return "", 0, "", fmt.Errorf("close file: %w", err)
	}
	if err := os.Rename(tmpPath, absPath); err != nil {
		return "", 0, "", fmt.Errorf("rename file: %w", err)
	}

	return relPath, written, hex.EncodeToString(hasher.Sum(nil)), nil
}

func (fs *FileStore) AbsPath(storedPath string) string {
	return filepath.Join(fs.rootDir, storedPath)
}

func (fs *FileStore) Delete(storedPath string) error {
	absPath := filepath.Join(fs.rootDir, storedPath)
	if err := os.Remove(absPath); err != nil && !os.IsNotExist(err) {
		return err
	}
	return nil
}

func (fs *FileStore) DeleteComponentDir(componentID int64) error {
	dir := fs.componentDir(componentID)
	if err := os.RemoveAll(dir); err != nil && !os.IsNotExist(err) {
		return err
	}
	return nil
}
