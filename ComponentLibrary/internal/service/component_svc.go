package service

import (
	"fmt"
	"io"
	"strings"

	"boomflow/component-library/internal/model"
	"boomflow/component-library/internal/repository"
	"boomflow/component-library/internal/storage"
)

var validFileTypes = map[string]bool{
	"olb": true, "dra": true, "pad": true, "psm": true, "bsm": true,
}

var validStatuses = map[string]bool{
	"active": true, "deprecated": true, "obsolete": true,
}

type ComponentService struct {
	components *repository.ComponentRepo
	files      *repository.FileRepo
	params     *repository.ParamRepo
	categories *repository.CategoryRepo
	store      *storage.FileStore
}

func NewComponentService(
	components *repository.ComponentRepo,
	files *repository.FileRepo,
	params *repository.ParamRepo,
	categories *repository.CategoryRepo,
	store *storage.FileStore,
) *ComponentService {
	return &ComponentService{
		components: components,
		files:      files,
		params:     params,
		categories: categories,
		store:      store,
	}
}

func (s *ComponentService) Search(params model.SearchParams) (*model.SearchResult, error) {
	result, err := s.components.Search(params)
	if err != nil {
		return nil, model.NewError(model.ErrCodeInternal, "Search failed", err.Error())
	}
	// Attach files to each component
	for i := range result.Items {
		files, err := s.files.ListByComponent(result.Items[i].ID)
		if err != nil {
			return nil, model.NewError(model.ErrCodeInternal, "Failed to load files", err.Error())
		}
		result.Items[i].Files = files
	}
	return result, nil
}

func (s *ComponentService) GetByID(id int64) (*model.Component, error) {
	comp, err := s.components.GetByID(id)
	if err != nil {
		return nil, model.NewError(model.ErrCodeInternal, "Failed to get component", err.Error())
	}
	if comp == nil {
		return nil, model.NewError(model.ErrCodeNotFound, "Component not found", "")
	}

	// Load category
	if comp.CategoryID != nil {
		cat, _ := s.categories.GetByID(*comp.CategoryID)
		comp.Category = cat
	}

	// Load files
	files, err := s.files.ListByComponent(comp.ID)
	if err != nil {
		return nil, model.NewError(model.ErrCodeInternal, "Failed to load files", err.Error())
	}
	comp.Files = files

	// Load params
	params, err := s.params.AsMap(comp.ID)
	if err != nil {
		return nil, model.NewError(model.ErrCodeInternal, "Failed to load params", err.Error())
	}
	comp.Params = params

	return comp, nil
}

func (s *ComponentService) Create(c *model.Component) error {
	c.PartNumber = strings.TrimSpace(c.PartNumber)
	if c.PartNumber == "" {
		return model.NewError(model.ErrCodeValidation, "Part number is required", "")
	}
	if c.Status == "" {
		c.Status = "active"
	}
	if !validStatuses[c.Status] {
		return model.NewError(model.ErrCodeValidation, "Invalid status", fmt.Sprintf("must be one of: active, deprecated, obsolete"))
	}
	if err := s.components.Create(c); err != nil {
		if strings.Contains(err.Error(), "Duplicate") {
			return model.NewError(model.ErrCodeConflict, "Part number already exists", c.PartNumber)
		}
		return model.NewError(model.ErrCodeInternal, "Failed to create component", err.Error())
	}
	return nil
}

func (s *ComponentService) Update(c *model.Component) error {
	c.PartNumber = strings.TrimSpace(c.PartNumber)
	if c.PartNumber == "" {
		return model.NewError(model.ErrCodeValidation, "Part number is required", "")
	}
	if !validStatuses[c.Status] {
		return model.NewError(model.ErrCodeValidation, "Invalid status", "")
	}
	existing, err := s.components.GetByID(c.ID)
	if err != nil {
		return model.NewError(model.ErrCodeInternal, "Failed to check component", err.Error())
	}
	if existing == nil {
		return model.NewError(model.ErrCodeNotFound, "Component not found", "")
	}
	if err := s.components.Update(c); err != nil {
		if strings.Contains(err.Error(), "Duplicate") {
			return model.NewError(model.ErrCodeConflict, "Part number already exists", c.PartNumber)
		}
		return model.NewError(model.ErrCodeInternal, "Failed to update component", err.Error())
	}
	return nil
}

func (s *ComponentService) Delete(id int64) error {
	existing, err := s.components.GetByID(id)
	if err != nil {
		return model.NewError(model.ErrCodeInternal, "Failed to check component", err.Error())
	}
	if existing == nil {
		return model.NewError(model.ErrCodeNotFound, "Component not found", "")
	}
	if err := s.components.Delete(id); err != nil {
		return model.NewError(model.ErrCodeInternal, "Failed to delete component", err.Error())
	}
	_ = s.store.DeleteComponentDir(id)
	return nil
}

func (s *ComponentService) UploadFile(componentID int64, fileType string, filename string, reader io.Reader) (*model.ComponentFile, error) {
	if !validFileTypes[fileType] {
		return nil, model.NewError(model.ErrCodeValidation, "Invalid file type", fmt.Sprintf("must be one of: olb, dra, pad, psm, bsm"))
	}
	existing, err := s.components.GetByID(componentID)
	if err != nil {
		return nil, model.NewError(model.ErrCodeInternal, "Failed to check component", err.Error())
	}
	if existing == nil {
		return nil, model.NewError(model.ErrCodeNotFound, "Component not found", "")
	}

	storedPath, fileSize, checksum, err := s.store.Store(componentID, filename, reader)
	if err != nil {
		return nil, model.NewError(model.ErrCodeInternal, "Failed to store file", err.Error())
	}

	f := &model.ComponentFile{
		ComponentID:  componentID,
		FileType:     fileType,
		OriginalName: filename,
		StoredPath:   storedPath,
		FileSize:     fileSize,
		SHA256:       checksum,
	}
	if err := s.files.Create(f); err != nil {
		_ = s.store.Delete(storedPath)
		return nil, model.NewError(model.ErrCodeInternal, "Failed to save file metadata", err.Error())
	}
	return f, nil
}

func (s *ComponentService) GetFile(fileID int64) (*model.ComponentFile, string, error) {
	f, err := s.files.GetByID(fileID)
	if err != nil {
		return nil, "", model.NewError(model.ErrCodeInternal, "Failed to get file", err.Error())
	}
	if f == nil {
		return nil, "", model.NewError(model.ErrCodeNotFound, "File not found", "")
	}
	return f, s.store.AbsPath(f.StoredPath), nil
}

func (s *ComponentService) DeleteFile(fileID int64) error {
	f, err := s.files.GetByID(fileID)
	if err != nil {
		return model.NewError(model.ErrCodeInternal, "Failed to get file", err.Error())
	}
	if f == nil {
		return model.NewError(model.ErrCodeNotFound, "File not found", "")
	}
	if err := s.files.Delete(fileID); err != nil {
		return model.NewError(model.ErrCodeInternal, "Failed to delete file record", err.Error())
	}
	_ = s.store.Delete(f.StoredPath)
	return nil
}

func (s *ComponentService) SetParams(componentID int64, params map[string]string) error {
	existing, err := s.components.GetByID(componentID)
	if err != nil {
		return model.NewError(model.ErrCodeInternal, "Failed to check component", err.Error())
	}
	if existing == nil {
		return model.NewError(model.ErrCodeNotFound, "Component not found", "")
	}
	if err := s.params.SetBatch(componentID, params); err != nil {
		return model.NewError(model.ErrCodeInternal, "Failed to set params", err.Error())
	}
	return nil
}

func (s *ComponentService) ListCategories() ([]model.Category, error) {
	cats, err := s.categories.List()
	if err != nil {
		return nil, model.NewError(model.ErrCodeInternal, "Failed to list categories", err.Error())
	}
	return cats, nil
}

func (s *ComponentService) CreateCategory(c *model.Category) error {
	c.Name = strings.TrimSpace(c.Name)
	if c.Name == "" {
		return model.NewError(model.ErrCodeValidation, "Category name is required", "")
	}
	if err := s.categories.Create(c); err != nil {
		if strings.Contains(err.Error(), "Duplicate") {
			return model.NewError(model.ErrCodeConflict, "Category already exists", c.Name)
		}
		return model.NewError(model.ErrCodeInternal, "Failed to create category", err.Error())
	}
	return nil
}

func (s *ComponentService) UpdateCategory(c *model.Category) error {
	c.Name = strings.TrimSpace(c.Name)
	if c.Name == "" {
		return model.NewError(model.ErrCodeValidation, "Category name is required", "")
	}
	if err := s.categories.Update(c); err != nil {
		return model.NewError(model.ErrCodeInternal, "Failed to update category", err.Error())
	}
	return nil
}

func (s *ComponentService) DeleteCategory(id int64) error {
	if err := s.categories.Delete(id); err != nil {
		return model.NewError(model.ErrCodeInternal, "Failed to delete category", err.Error())
	}
	return nil
}
